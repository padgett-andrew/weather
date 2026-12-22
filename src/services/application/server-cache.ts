import {
  type CachedTile,
  type EdgeCodec,
  estimateJsonBytes,
  jsonEdgeCodec,
  tileEdgeCodec,
} from "./cache-codecs";
import { isTestEnvironment, type WaitUntilFn } from "./request-context";

export {
  attachRequestClientIp,
  attachRequestWaitUntil,
  getRequestClientIp,
  getRequestWaitUntil,
  isTestEnvironment,
  type WaitUntilFn,
} from "./request-context";

type CacheStatus = "HIT" | "MISS" | "STALE" | "BYPASS";

export interface EdgeCacheLike {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
}

export interface ServerCacheOptions<T> {
  readonly maxEntries?: number;
  readonly maxBytes?: number;
  readonly sizeOf?: (value: T) => number;
  readonly bypassInTest?: boolean;
  readonly edgeCodec?: EdgeCodec<T>;
  readonly edgeCache?: EdgeCacheLike;
}

export interface CacheTtlSpec {
  readonly ttlMs: number;
  readonly swrMs?: number;
}

export interface GetOrFetchOptions<T> {
  readonly ttlMs: number;
  readonly swrMs?: number;
  readonly shouldCache?: (value: T) => boolean;
  readonly resolveTtl?: (value: T) => CacheTtlSpec | null;
  readonly waitUntil?: WaitUntilFn;
}

export interface GetOrFetchResult<T> {
  readonly value: T;
  readonly cacheStatus: CacheStatus;
}

interface CacheEntry<T> {
  readonly value: T;
  readonly freshUntil: number;
  readonly staleUntil: number;
  readonly bytes: number;
}

const EDGE_FRESH_HEADER = "X-Cache-Fresh-Until";
const EDGE_STALE_HEADER = "X-Cache-Stale-Until";
const BACKGROUND_REFRESH_COOLDOWN_MS = 15_000;

const registeredCaches = new Set<{ clear(): void }>();

function getDefaultEdgeCache(): EdgeCacheLike | null {
  const g = globalThis as unknown as { caches?: { default?: EdgeCacheLike } };
  const def = g.caches?.default;
  if (def && typeof def.match === "function" && typeof def.put === "function") {
    return def;
  }
  return null;
}

function isCloudflareWorkersRuntime(): boolean {
  if (getDefaultEdgeCache() !== null) return true;
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  return nav?.userAgent === "Cloudflare-Workers";
}

function buildEdgeCacheRequest(namespace: string, key: string): Request {
  return new Request(
    `https://weather.apadgett.com/__cache/${namespace}/${encodeURIComponent(key)}`,
    {
      method: "GET",
    }
  );
}

export class ServerCache<T = unknown> {
  private readonly entries = new Map<string, CacheEntry<T>>();
  private readonly inFlight = new Map<string, Promise<T>>();
  private readonly backgroundRefreshUntil = new Map<string, number>();
  private readonly maxEntries: number;
  private readonly maxBytes?: number;
  private readonly sizeOf?: (value: T) => number;
  private readonly bypassInTest: boolean;
  private readonly edgeCodec?: EdgeCodec<T>;
  private readonly explicitEdgeCache?: EdgeCacheLike;
  private totalBytes = 0;
  private generation = 0;

  constructor(options: ServerCacheOptions<T> = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? 250);
    this.maxBytes = options.maxBytes !== undefined ? Math.max(1, options.maxBytes) : undefined;
    this.sizeOf = options.sizeOf;
    this.bypassInTest = options.bypassInTest ?? true;
    this.edgeCodec = options.edgeCodec;
    this.explicitEdgeCache = options.edgeCache;
    registeredCaches.add(this);
  }

  get size(): number {
    return this.entries.size;
  }

  get byteSize(): number {
    return this.totalBytes;
  }

  clear(): void {
    this.generation += 1;
    this.entries.clear();
    this.inFlight.clear();
    this.backgroundRefreshUntil.clear();
    this.totalBytes = 0;
  }

  private matchMemoryEntry(key: string, now: number): GetOrFetchResult<T> | null {
    const existing = this.entries.get(key);
    if (!existing) return null;
    if (now < existing.freshUntil) {
      this.touch(key, existing);
      return { value: existing.value, cacheStatus: "HIT" };
    }
    if (now < existing.staleUntil) {
      this.touch(key, existing);
      return { value: existing.value, cacheStatus: "STALE" };
    }
    this.deleteEntry(key, existing);
    return null;
  }

  async peek(key: string): Promise<GetOrFetchResult<T> | null> {
    if (this.bypassInTest && isTestEnvironment()) return null;
    const now = Date.now();
    const memHit = this.matchMemoryEntry(key, now);
    if (memHit) return memHit;
    const edge = this.resolveEdgeCache();
    return edge && this.edgeCodec ? this.matchEdgeEntry(edge, this.edgeCodec, key, now) : null;
  }

  async getOrFetch(
    key: string,
    options: GetOrFetchOptions<T>,
    fetcher: () => Promise<T>
  ): Promise<GetOrFetchResult<T>> {
    if (this.bypassInTest && isTestEnvironment()) {
      return { value: await fetcher(), cacheStatus: "BYPASS" };
    }

    const now = Date.now();
    const memHit = this.matchMemoryEntry(key, now);
    if (memHit) {
      if (memHit.cacheStatus === "STALE") this.triggerBackgroundRefresh(key, options, fetcher);
      return memHit;
    }

    const coalesce = this.shouldCoalesceInFlight();
    const pending = coalesce ? this.inFlight.get(key) : undefined;
    if (pending) return { value: await pending, cacheStatus: "MISS" };

    const edge = this.resolveEdgeCache();
    if (edge && this.edgeCodec) {
      const edgeHit = await this.matchEdgeEntry(edge, this.edgeCodec, key, now);
      if (edgeHit) {
        if (edgeHit.cacheStatus === "STALE") this.triggerBackgroundRefresh(key, options, fetcher);
        return edgeHit;
      }
      const raced = coalesce ? this.inFlight.get(key) : undefined;
      if (raced) return { value: await raced, cacheStatus: "MISS" };
    }

    return { value: await this.startFetch(key, options, fetcher), cacheStatus: "MISS" };
  }

  private shouldCoalesceInFlight(): boolean {
    return !this.explicitEdgeCache && !isCloudflareWorkersRuntime();
  }

  private resolveEdgeCache(): EdgeCacheLike | null {
    if (!this.edgeCodec) return null;
    return this.explicitEdgeCache ?? getDefaultEdgeCache();
  }

  private triggerBackgroundRefresh(
    key: string,
    options: GetOrFetchOptions<T>,
    fetcher: () => Promise<T>
  ): void {
    if (this.shouldCoalesceInFlight() && this.inFlight.has(key)) return;
    const now = Date.now();
    const cooldownUntil = this.backgroundRefreshUntil.get(key) ?? 0;
    if (now < cooldownUntil) return;

    const until = now + BACKGROUND_REFRESH_COOLDOWN_MS;
    this.backgroundRefreshUntil.set(key, until);
    const refresh = this.startFetch(key, options, fetcher)
      .catch(() => undefined)
      .finally(() => {
        if (this.backgroundRefreshUntil.get(key) === until) {
          this.backgroundRefreshUntil.delete(key);
        }
      });
    options.waitUntil?.(refresh);
  }

  private async matchEdgeEntry(
    edge: EdgeCacheLike,
    codec: EdgeCodec<T>,
    key: string,
    now: number
  ): Promise<GetOrFetchResult<T> | null> {
    try {
      const matched = await edge.match(buildEdgeCacheRequest(codec.namespace, key));
      if (!matched) return null;

      const freshUntil = Number(matched.headers.get(EDGE_FRESH_HEADER) ?? 0);
      const staleUntil = Number(matched.headers.get(EDGE_STALE_HEADER) ?? 0);
      if (!Number.isFinite(staleUntil) || now >= staleUntil) return null;

      const value = await codec.deserialize(matched);
      this.setEntry(key, value, freshUntil, staleUntil);
      return { value, cacheStatus: now < freshUntil ? "HIT" : "STALE" };
    } catch {
      return null;
    }
  }

  private writeToEdgeCache(
    key: string,
    value: T,
    freshUntil: number,
    staleUntil: number,
    options: GetOrFetchOptions<T>
  ): void {
    const edge = this.resolveEdgeCache();
    const codec = this.edgeCodec;
    if (!edge || !codec) return;

    try {
      const { body, contentType } = codec.serialize(value);
      const maxAgeSec = Math.max(1, Math.ceil((staleUntil - Date.now()) / 1000));
      const response = new Response(body, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": `public, max-age=${maxAgeSec}`,
          [EDGE_FRESH_HEADER]: String(freshUntil),
          [EDGE_STALE_HEADER]: String(staleUntil),
        },
      });
      const putPromise = edge
        .put(buildEdgeCacheRequest(codec.namespace, key), response)
        .catch(() => undefined);
      if (options.waitUntil) {
        options.waitUntil(putPromise);
      } else {
        void putPromise;
      }
    } catch {
      // Ignore edge cache serialization errors cleanly
    }
  }

  private resolveEntryTtl(value: T, options: GetOrFetchOptions<T>): CacheTtlSpec | null {
    if (options.resolveTtl) return options.resolveTtl(value);
    if (options.shouldCache && !options.shouldCache(value)) return null;
    return { ttlMs: options.ttlMs, swrMs: options.swrMs };
  }

  private startFetch(
    key: string,
    options: GetOrFetchOptions<T>,
    fetcher: () => Promise<T>
  ): Promise<T> {
    const gen = this.generation;
    const promise = (async () => {
      const value = await fetcher();
      if (this.generation === gen) {
        const spec = this.resolveEntryTtl(value, options);
        if (spec && spec.ttlMs > 0) {
          const now = Date.now();
          const swrMs = Math.max(0, spec.swrMs ?? 0);
          const freshUntil = now + spec.ttlMs;
          const staleUntil = freshUntil + swrMs;
          this.setEntry(key, value, freshUntil, staleUntil);
          this.writeToEdgeCache(key, value, freshUntil, staleUntil, options);
        }
      }
      return value;
    })();

    if (this.shouldCoalesceInFlight()) {
      this.inFlight.set(key, promise);
      const cleanup = () => {
        if (this.inFlight.get(key) === promise) this.inFlight.delete(key);
      };
      void promise.then(cleanup, cleanup);
    }
    return promise;
  }

  private touch(key: string, entry: CacheEntry<T>): void {
    this.entries.delete(key);
    this.entries.set(key, entry);
  }

  private deleteEntry(key: string, entry: CacheEntry<T>): void {
    this.entries.delete(key);
    this.totalBytes = Math.max(0, this.totalBytes - entry.bytes);
  }

  private setEntry(key: string, value: T, freshUntil: number, staleUntil: number): void {
    const rawBytes = this.sizeOf ? this.sizeOf(value) : 0;
    if (!Number.isFinite(rawBytes)) return;
    const bytes = Math.max(0, rawBytes);
    if (this.maxBytes !== undefined && bytes > this.maxBytes) return;

    const previous = this.entries.get(key);
    if (previous) this.deleteEntry(key, previous);

    this.entries.set(key, { value, freshUntil, staleUntil, bytes });
    this.totalBytes += bytes;
    this.evictIfNeeded();
  }

  private evictIfNeeded(): void {
    while (
      this.entries.size > this.maxEntries ||
      (this.maxBytes !== undefined && this.totalBytes > this.maxBytes)
    ) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.entries.get(oldestKey);
      if (!oldest) break;
      this.deleteEntry(oldestKey, oldest);
    }
  }
}

const jsonRouteCache = new ServerCache<unknown>({
  maxEntries: 120,
  maxBytes: 5 * 1024 * 1024,
  sizeOf: estimateJsonBytes,
  edgeCodec: jsonEdgeCodec,
});

export const tileCache = new ServerCache<CachedTile>({
  maxEntries: 64,
  maxBytes: 4 * 1024 * 1024,
  sizeOf: (tile) => tile.bytes.byteLength,
  edgeCodec: tileEdgeCodec,
});

export async function peekJsonRouteCache<T>(key: string): Promise<GetOrFetchResult<T> | null> {
  const result = await jsonRouteCache.peek(key);
  return result ? { value: result.value as T, cacheStatus: result.cacheStatus } : null;
}

export async function withJsonRouteCache<T>(
  key: string,
  options: GetOrFetchOptions<T>,
  fetcher: () => Promise<T>
): Promise<GetOrFetchResult<T>> {
  const result = await jsonRouteCache.getOrFetch(
    key,
    {
      ttlMs: options.ttlMs,
      swrMs: options.swrMs,
      waitUntil: options.waitUntil,
      shouldCache: options.shouldCache ? (value) => options.shouldCache!(value as T) : undefined,
      resolveTtl: options.resolveTtl ? (value) => options.resolveTtl!(value as T) : undefined,
    },
    fetcher
  );
  return { value: result.value as T, cacheStatus: result.cacheStatus };
}

export function clearAllServerCaches(): void {
  for (const cache of registeredCaches) cache.clear();
}
