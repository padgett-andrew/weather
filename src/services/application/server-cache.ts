type CacheStatus = "HIT" | "MISS" | "STALE" | "BYPASS";
export type WaitUntilFn = (promise: Promise<unknown>) => void;

export interface EdgeCacheLike {
  match(request: Request | string): Promise<Response | undefined>;
  put(request: Request | string, response: Response): Promise<void>;
}

export interface EdgeCodec<T> {
  readonly namespace: string;
  readonly serialize: (value: T) => { body: BodyInit; contentType: string };
  readonly deserialize: (response: Response) => Promise<T>;
}

export interface ServerCacheOptions<T> {
  readonly maxEntries?: number;
  readonly maxBytes?: number;
  readonly sizeOf?: (value: T) => number;
  readonly bypassInTest?: boolean;
  readonly edgeCodec?: EdgeCodec<T>;
  readonly edgeCache?: EdgeCacheLike;
}

export interface GetOrFetchOptions<T> {
  readonly ttlMs: number;
  readonly swrMs?: number;
  readonly shouldCache?: (value: T) => boolean;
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

const registeredCaches = new Set<{ clear(): void }>();
const requestWaitUntilMap = new WeakMap<Request, WaitUntilFn>();
const requestClientIpMap = new WeakMap<Request, string>();

export function attachRequestWaitUntil(request: Request, waitUntil: WaitUntilFn): void {
  requestWaitUntilMap.set(request, waitUntil);
}

export function getRequestWaitUntil(request?: Request): WaitUntilFn | undefined {
  return request ? requestWaitUntilMap.get(request) : undefined;
}

export function attachRequestClientIp(request: Request, ip: string): void {
  if (ip) requestClientIpMap.set(request, ip);
}

export function getRequestClientIp(request?: Request): string | undefined {
  return request ? requestClientIpMap.get(request) : undefined;
}

export function isTestEnvironment(): boolean {
  return process.env.NODE_ENV === "test" || process.env.VITEST === "true";
}

function getDefaultEdgeCache(): EdgeCacheLike | null {
  const g = globalThis as unknown as { caches?: { default?: EdgeCacheLike } };
  const def = g.caches?.default;
  if (def && typeof def.match === "function" && typeof def.put === "function") {
    return def;
  }
  return null;
}

function buildEdgeCacheRequest(namespace: string, key: string): Request {
  return new Request(`https://cache.weather.internal/${namespace}/${encodeURIComponent(key)}`, {
    method: "GET",
  });
}

export class ServerCache<T = unknown> {
  private readonly entries = new Map<string, CacheEntry<T>>();
  private readonly inFlight = new Map<string, Promise<T>>();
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
    this.totalBytes = 0;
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
    const existing = this.entries.get(key);
    if (existing) {
      if (now < existing.freshUntil) {
        this.touch(key, existing);
        return { value: existing.value, cacheStatus: "HIT" };
      }
      if (now < existing.staleUntil) {
        this.touch(key, existing);
        this.triggerBackgroundRefresh(key, options, fetcher);
        return { value: existing.value, cacheStatus: "STALE" };
      }
      this.deleteEntry(key, existing);
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      return { value: await pending, cacheStatus: "MISS" };
    }

    const edge = this.resolveEdgeCache();
    if (edge && this.edgeCodec) {
      const edgeHit = await this.readFromEdgeCache(
        edge,
        this.edgeCodec,
        key,
        now,
        options,
        fetcher
      );
      if (edgeHit) return edgeHit;
      const racedPending = this.inFlight.get(key);
      if (racedPending) {
        return { value: await racedPending, cacheStatus: "MISS" };
      }
    }

    return { value: await this.startFetch(key, options, fetcher), cacheStatus: "MISS" };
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
    if (this.inFlight.has(key)) return;
    const refresh = this.startFetch(key, options, fetcher).catch(() => undefined);
    options.waitUntil?.(refresh);
  }

  private async readFromEdgeCache(
    edge: EdgeCacheLike,
    codec: EdgeCodec<T>,
    key: string,
    now: number,
    options: GetOrFetchOptions<T>,
    fetcher: () => Promise<T>
  ): Promise<GetOrFetchResult<T> | null> {
    try {
      const matched = await edge.match(buildEdgeCacheRequest(codec.namespace, key));
      if (!matched) return null;

      const freshUntil = Number(matched.headers.get(EDGE_FRESH_HEADER) ?? 0);
      const staleUntil = Number(matched.headers.get(EDGE_STALE_HEADER) ?? 0);
      if (!Number.isFinite(staleUntil) || now >= staleUntil) return null;

      const value = await codec.deserialize(matched);
      this.setEntry(key, value, freshUntil, staleUntil);

      if (now < freshUntil) {
        return { value, cacheStatus: "HIT" };
      }
      this.triggerBackgroundRefresh(key, options, fetcher);
      return { value, cacheStatus: "STALE" };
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

  private startFetch(
    key: string,
    options: GetOrFetchOptions<T>,
    fetcher: () => Promise<T>
  ): Promise<T> {
    const gen = this.generation;
    const promise = (async () => {
      const value = await fetcher();
      if (this.generation === gen) {
        const allowCache = options.shouldCache ? options.shouldCache(value) : true;
        if (allowCache && options.ttlMs > 0) {
          const now = Date.now();
          const swrMs = Math.max(0, options.swrMs ?? 0);
          const freshUntil = now + options.ttlMs;
          const staleUntil = freshUntil + swrMs;
          this.setEntry(key, value, freshUntil, staleUntil);
          this.writeToEdgeCache(key, value, freshUntil, staleUntil, options);
        }
      }
      return value;
    })();

    this.inFlight.set(key, promise);
    const cleanup = () => {
      if (this.inFlight.get(key) === promise) this.inFlight.delete(key);
    };
    void promise.then(cleanup, cleanup);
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

export interface CachedTile {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

const jsonEdgeCodec: EdgeCodec<unknown> = {
  namespace: "json",
  serialize: (value) => ({
    body: JSON.stringify(value),
    contentType: "application/json; charset=utf-8",
  }),
  deserialize: (response) => response.json(),
};

const tileEdgeCodec: EdgeCodec<CachedTile> = {
  namespace: "tile",
  serialize: (tile) => ({
    body: new Uint8Array(tile.bytes),
    contentType: tile.contentType,
  }),
  deserialize: async (response) => ({
    bytes: new Uint8Array(await response.arrayBuffer()),
    contentType: response.headers.get("Content-Type") || "image/png",
  }),
};

const utf8Encoder = new TextEncoder();

function estimateJsonBytes(value: unknown): number {
  try {
    return utf8Encoder.encode(JSON.stringify(value)).byteLength;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

const jsonRouteCache = new ServerCache<unknown>({
  maxEntries: 250,
  maxBytes: 16 * 1024 * 1024,
  sizeOf: estimateJsonBytes,
  edgeCodec: jsonEdgeCodec,
});

export const tileCache = new ServerCache<CachedTile>({
  maxEntries: 500,
  maxBytes: 32 * 1024 * 1024,
  sizeOf: (tile) => tile.bytes.byteLength,
  edgeCodec: tileEdgeCodec,
});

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
    },
    fetcher
  );
  return { value: result.value as T, cacheStatus: result.cacheStatus };
}

export function clearAllServerCaches(): void {
  for (const cache of registeredCaches) cache.clear();
}
