export type CacheStatus = "HIT" | "MISS" | "STALE" | "BYPASS";

export interface ServerCacheOptions<T> {
  readonly maxEntries?: number;
  readonly maxBytes?: number;
  readonly sizeOf?: (value: T) => number;
  readonly bypassInTest?: boolean;
}

export interface GetOrFetchOptions<T> {
  readonly ttlMs: number;
  readonly swrMs?: number;
  readonly shouldCache?: (value: T) => boolean;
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

const registeredCaches = new Set<{ clear(): void }>();

function isTestEnvironment(): boolean {
  return process.env.NODE_ENV === "test" || process.env.VITEST === "true";
}

export class ServerCache<T = unknown> {
  private readonly entries = new Map<string, CacheEntry<T>>();
  private readonly inFlight = new Map<string, Promise<T>>();
  private readonly maxEntries: number;
  private readonly maxBytes?: number;
  private readonly sizeOf?: (value: T) => number;
  private readonly bypassInTest: boolean;
  private totalBytes = 0;
  private generation = 0;

  constructor(options: ServerCacheOptions<T> = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? 250);
    this.maxBytes =
      options.maxBytes !== undefined ? Math.max(1, options.maxBytes) : undefined;
    this.sizeOf = options.sizeOf;
    this.bypassInTest = options.bypassInTest ?? true;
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
        if (!this.inFlight.has(key)) {
          void this.startFetch(key, options, fetcher).catch(() => undefined);
        }
        return { value: existing.value, cacheStatus: "STALE" };
      }
      this.deleteEntry(key, existing);
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      return { value: await pending, cacheStatus: "MISS" };
    }
    return { value: await this.startFetch(key, options, fetcher), cacheStatus: "MISS" };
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
          this.setEntry(key, value, now + options.ttlMs, now + options.ttlMs + swrMs);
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

export const jsonRouteCache = new ServerCache<unknown>({ maxEntries: 250 });

export const tileCache = new ServerCache<CachedTile>({
  maxEntries: 500,
  maxBytes: 32 * 1024 * 1024,
  sizeOf: (tile) => tile.bytes.byteLength,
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
      shouldCache: options.shouldCache
        ? (value) => options.shouldCache!(value as T)
        : undefined,
    },
    fetcher
  );
  return { value: result.value as T, cacheStatus: result.cacheStatus };
}

export function clearAllServerCaches(): void {
  for (const cache of registeredCaches) cache.clear();
}
