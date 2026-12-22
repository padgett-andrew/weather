import { afterEach, describe, expect, it, vi } from "vitest";
import { clearAllServerCaches, ServerCache } from "@/services/application/server-cache";

describe("ServerCache", () => {
  afterEach(() => {
    vi.useRealTimers();
    clearAllServerCaches();
  });

  it("bypasses caching by default in test environments", async () => {
    const cache = new ServerCache<string>();
    let calls = 0;
    const fetcher = async () => `val-${++calls}`;

    const first = await cache.getOrFetch("k1", { ttlMs: 60_000 }, fetcher);
    const second = await cache.getOrFetch("k1", { ttlMs: 60_000 }, fetcher);

    expect(first).toEqual({ value: "val-1", cacheStatus: "BYPASS" });
    expect(second).toEqual({ value: "val-2", cacheStatus: "BYPASS" });
    expect(calls).toBe(2);
    expect(cache.size).toBe(0);
  });

  it("returns MISS then HIT within TTL and refreshes after expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T12:00:00Z"));

    const cache = new ServerCache<string>({ bypassInTest: false });
    let calls = 0;
    const fetcher = async () => `v${++calls}`;

    const miss = await cache.getOrFetch("weather:msp", { ttlMs: 10_000 }, fetcher);
    expect(miss).toEqual({ value: "v1", cacheStatus: "MISS" });

    vi.advanceTimersByTime(5_000);
    const hit = await cache.getOrFetch("weather:msp", { ttlMs: 10_000 }, fetcher);
    expect(hit).toEqual({ value: "v1", cacheStatus: "HIT" });
    expect(calls).toBe(1);

    vi.advanceTimersByTime(6_000);
    const refreshed = await cache.getOrFetch("weather:msp", { ttlMs: 10_000 }, fetcher);
    expect(refreshed).toEqual({ value: "v2", cacheStatus: "MISS" });
    expect(calls).toBe(2);
  });

  it("serves STALE during SWR window and safely catches background refresh errors", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T12:00:00Z"));

    const cache = new ServerCache<string>({ bypassInTest: false });
    let calls = 0;

    await cache.getOrFetch("swr-key", { ttlMs: 10_000, swrMs: 20_000 }, async () => {
      calls += 1;
      return "initial";
    });

    // Move into SWR window (after 10s fresh TTL, before 30s stale ceiling)
    vi.advanceTimersByTime(15_000);
    const staleSuccess = await cache.getOrFetch(
      "swr-key",
      { ttlMs: 10_000, swrMs: 20_000 },
      async () => {
        calls += 1;
        return "refreshed";
      }
    );
    expect(staleSuccess).toEqual({ value: "initial", cacheStatus: "STALE" });

    // Flush microtasks for background refresh
    await Promise.resolve();
    await Promise.resolve();

    const nowFresh = await cache.getOrFetch(
      "swr-key",
      { ttlMs: 10_000, swrMs: 20_000 },
      async () => "should-not-run"
    );
    expect(nowFresh).toEqual({ value: "refreshed", cacheStatus: "HIT" });
    expect(calls).toBe(2);

    // Move into SWR window again and fail background refresh — must not reject unhandled
    vi.advanceTimersByTime(15_000);
    const staleOnFailure = await cache.getOrFetch(
      "swr-key",
      { ttlMs: 10_000, swrMs: 20_000 },
      async () => {
        calls += 1;
        throw new Error("upstream 503");
      }
    );
    expect(staleOnFailure).toEqual({ value: "refreshed", cacheStatus: "STALE" });
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toBe(3);
  });

  it("coalesces concurrent in-flight requests for the same key", async () => {
    const cache = new ServerCache<string>({ bypassInTest: false });
    let calls = 0;
    let resolveFetch!: (val: string) => void;
    const fetcher = () => {
      calls += 1;
      return new Promise<string>((resolve) => {
        resolveFetch = resolve;
      });
    };

    const p1 = cache.getOrFetch("shared", { ttlMs: 60_000 }, fetcher);
    const p2 = cache.getOrFetch("shared", { ttlMs: 60_000 }, fetcher);

    expect(calls).toBe(1);
    resolveFetch("coalesced-value");

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual({ value: "coalesced-value", cacheStatus: "MISS" });
    expect(r2).toEqual({ value: "coalesced-value", cacheStatus: "MISS" });
  });

  it("enforces LRU maxEntries eviction", async () => {
    const cache = new ServerCache<string>({
      maxEntries: 2,
      bypassInTest: false,
    });

    await cache.getOrFetch("a", { ttlMs: 60_000 }, async () => "A");
    await cache.getOrFetch("b", { ttlMs: 60_000 }, async () => "B");
    // Touch "a" so "b" becomes least-recently-used
    const hitA = await cache.getOrFetch("a", { ttlMs: 60_000 }, async () => "A2");
    expect(hitA.cacheStatus).toBe("HIT");

    // Inserting "c" should evict "b", keeping "a" and "c"
    await cache.getOrFetch("c", { ttlMs: 60_000 }, async () => "C");
    expect(cache.size).toBe(2);

    const checkA = await cache.getOrFetch("a", { ttlMs: 60_000 }, async () => "A3");
    const checkB = await cache.getOrFetch("b", { ttlMs: 60_000 }, async () => "B2");
    expect(checkA).toEqual({ value: "A", cacheStatus: "HIT" });
    expect(checkB).toEqual({ value: "B2", cacheStatus: "MISS" });
  });

  it("enforces maxBytes eviction using sizeOf", async () => {
    const cache = new ServerCache<Uint8Array>({
      maxEntries: 10,
      maxBytes: 10,
      sizeOf: (buf) => buf.byteLength,
      bypassInTest: false,
    });

    await cache.getOrFetch("t1", { ttlMs: 60_000 }, async () => new Uint8Array(6));
    expect(cache.byteSize).toBe(6);

    await cache.getOrFetch("t2", { ttlMs: 60_000 }, async () => new Uint8Array(6));
    expect(cache.size).toBe(1);
    expect(cache.byteSize).toBe(6);

    // Oversized item (> maxBytes) should not be stored or evict existing items
    const huge = await cache.getOrFetch("huge", { ttlMs: 60_000 }, async () => new Uint8Array(20));
    expect(huge.cacheStatus).toBe("MISS");
    expect(cache.size).toBe(1);
    expect(cache.byteSize).toBe(6);
  });

  it("does not cache values rejected by shouldCache or thrown errors", async () => {
    const cache = new ServerCache<{ ok: boolean }>({ bypassInTest: false });
    let calls = 0;

    const degraded = await cache.getOrFetch(
      "degraded",
      { ttlMs: 60_000, shouldCache: (v) => v.ok },
      async () => {
        calls += 1;
        return { ok: false };
      }
    );
    expect(degraded).toEqual({ value: { ok: false }, cacheStatus: "MISS" });
    expect(cache.size).toBe(0);

    await expect(
      cache.getOrFetch("err-key", { ttlMs: 60_000 }, async () => {
        calls += 1;
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");
    expect(cache.size).toBe(0);

    const recovered = await cache.getOrFetch("err-key", { ttlMs: 60_000 }, async () => {
      calls += 1;
      return { ok: true };
    });
    expect(recovered).toEqual({ value: { ok: true }, cacheStatus: "MISS" });
    expect(cache.size).toBe(1);
    expect(calls).toBe(3);
  });

  it("clears all registered caches via clearAllServerCaches()", async () => {
    const cacheA = new ServerCache<string>({ bypassInTest: false });
    const cacheB = new ServerCache<string>({ bypassInTest: false });

    await cacheA.getOrFetch("k", { ttlMs: 60_000 }, async () => "a");
    await cacheB.getOrFetch("k", { ttlMs: 60_000 }, async () => "b");
    expect(cacheA.size).toBe(1);
    expect(cacheB.size).toBe(1);

    clearAllServerCaches();
    expect(cacheA.size).toBe(0);
    expect(cacheB.size).toBe(0);
  });

  it("prevents pre-clear in-flight fetches from resurrecting entries or clobbering post-clear entries", async () => {
    const cache = new ServerCache<string>({ bypassInTest: false });

    // Case 1: plain clear() during in-flight fetch must not resurrect cleared entry
    let resolveFirst!: (val: string) => void;
    const pFirst = cache.getOrFetch(
      "resurrect-key",
      { ttlMs: 60_000 },
      () =>
        new Promise<string>((resolve) => {
          resolveFirst = resolve;
        })
    );

    cache.clear();
    resolveFirst("STALE_PRE_CLEAR");
    expect(await pFirst).toEqual({ value: "STALE_PRE_CLEAR", cacheStatus: "MISS" });
    expect(cache.size).toBe(0);

    // Case 2: clearAllServerCaches() during in-flight fetch must not clobber newer post-clear entry
    let resolveOld!: (val: string) => void;
    const pOld = cache.getOrFetch(
      "clobber-key",
      { ttlMs: 60_000 },
      () =>
        new Promise<string>((resolve) => {
          resolveOld = resolve;
        })
    );

    clearAllServerCaches();

    const freshInsert = await cache.getOrFetch(
      "clobber-key",
      { ttlMs: 60_000 },
      async () => "FRESH_POST_CLEAR"
    );
    expect(freshInsert).toEqual({ value: "FRESH_POST_CLEAR", cacheStatus: "MISS" });

    resolveOld("OLD_PRE_CLEAR_STALE");
    expect(await pOld).toEqual({ value: "OLD_PRE_CLEAR_STALE", cacheStatus: "MISS" });

    const afterRace = await cache.getOrFetch(
      "clobber-key",
      { ttlMs: 60_000 },
      async () => "SHOULD_NOT_RUN"
    );
    expect(afterRace).toEqual({ value: "FRESH_POST_CLEAR", cacheStatus: "HIT" });
    expect(cache.size).toBe(1);
  });

  it("ignores non-finite sizeOf results (NaN, Infinity, -Infinity) without corrupting maxBytes eviction", async () => {
    const sizes = new Map<string, number>([
      ["nan", Number.NaN],
      ["pos-inf", Number.POSITIVE_INFINITY],
      ["neg-inf", Number.NEGATIVE_INFINITY],
      ["ok1", 60],
      ["ok2", 60],
    ]);

    const cache = new ServerCache<string>({
      maxEntries: 10,
      maxBytes: 100,
      sizeOf: (v) => sizes.get(v) ?? 0,
      bypassInTest: false,
    });

    for (const bad of ["nan", "pos-inf", "neg-inf"]) {
      const res = await cache.getOrFetch(bad, { ttlMs: 60_000 }, async () => bad);
      expect(res).toEqual({ value: bad, cacheStatus: "MISS" });
      expect(cache.size).toBe(0);
      expect(Number.isFinite(cache.byteSize)).toBe(true);
      expect(cache.byteSize).toBe(0);
    }

    await cache.getOrFetch("ok1", { ttlMs: 60_000 }, async () => "ok1");
    expect(cache.size).toBe(1);
    expect(cache.byteSize).toBe(60);

    // Second 60-byte item exceeds maxBytes=100, so ok1 must be evicted cleanly
    await cache.getOrFetch("ok2", { ttlMs: 60_000 }, async () => "ok2");
    expect(cache.size).toBe(1);
    expect(Number.isFinite(cache.byteSize)).toBe(true);
    expect(cache.byteSize).toBe(60);

    const checkOk2 = await cache.getOrFetch("ok2", { ttlMs: 60_000 }, async () => "new");
    const checkOk1 = await cache.getOrFetch("ok1", { ttlMs: 60_000 }, async () => "ok1");
    expect(checkOk2).toEqual({ value: "ok2", cacheStatus: "HIT" });
    expect(checkOk1).toEqual({ value: "ok1", cacheStatus: "MISS" });
    expect(cache.byteSize).toBe(60);
  });

  it("registers SWR background refreshes and L2 edge writes with waitUntil and hydrates cold isolates from caches.default", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));

    const edgeStore = new Map<string, Response>();
    const mockEdgeCache = {
      async match(req: Request | string) {
        const key = typeof req === "string" ? req : req.url;
        const found = edgeStore.get(key);
        return found ? found.clone() : undefined;
      },
      async put(req: Request | string, res: Response) {
        const key = typeof req === "string" ? req : req.url;
        edgeStore.set(key, res.clone());
      },
    };

    const jsonCodec = {
      namespace: "json",
      serialize: (v: { msg: string; ok: boolean }) => ({
        body: JSON.stringify(v),
        contentType: "application/json",
      }),
      deserialize: (res: Response) => res.json() as Promise<{ msg: string; ok: boolean }>,
    };

    const waitUntilCalls: Promise<unknown>[] = [];
    const waitUntil = (p: Promise<unknown>) => {
      waitUntilCalls.push(p);
    };

    const isolateA = new ServerCache<{ msg: string; ok: boolean }>({
      bypassInTest: false,
      edgeCodec: jsonCodec,
      edgeCache: mockEdgeCache,
    });

    // Degraded value rejected by shouldCache must NOT be written to L2 edge cache
    const degraded = await isolateA.getOrFetch(
      "forecast:msp",
      { ttlMs: 10_000, swrMs: 20_000, shouldCache: (v) => v.ok, waitUntil },
      async () => ({ msg: "degraded", ok: false })
    );
    expect(degraded.cacheStatus).toBe("MISS");
    expect(edgeStore.size).toBe(0);

    // Healthy value writes to L2 via waitUntil
    const first = await isolateA.getOrFetch(
      "forecast:msp",
      { ttlMs: 10_000, swrMs: 20_000, shouldCache: (v) => v.ok, waitUntil },
      async () => ({ msg: "fresh-v1", ok: true })
    );
    expect(first).toEqual({ value: { msg: "fresh-v1", ok: true }, cacheStatus: "MISS" });
    expect(waitUntilCalls.length).toBe(1);
    await Promise.all(waitUntilCalls);
    expect(edgeStore.size).toBe(1);

    // Cold isolate B (empty L1) reads HIT directly from L2 edge cache
    const isolateB = new ServerCache<{ msg: string; ok: boolean }>({
      bypassInTest: false,
      edgeCodec: jsonCodec,
      edgeCache: mockEdgeCache,
    });
    const coldHit = await isolateB.getOrFetch(
      "forecast:msp",
      { ttlMs: 10_000, swrMs: 20_000, waitUntil },
      async () => ({ msg: "should-not-fetch", ok: true })
    );
    expect(coldHit).toEqual({ value: { msg: "fresh-v1", ok: true }, cacheStatus: "HIT" });

    // Advance into SWR window -> serves STALE and schedules background refresh via waitUntil
    vi.advanceTimersByTime(15_000);
    const beforeSwrCount = waitUntilCalls.length;
    const stale = await isolateB.getOrFetch(
      "forecast:msp",
      { ttlMs: 10_000, swrMs: 20_000, waitUntil },
      async () => ({ msg: "refreshed-v2", ok: true })
    );
    expect(stale).toEqual({ value: { msg: "fresh-v1", ok: true }, cacheStatus: "STALE" });
    expect(waitUntilCalls.length).toBeGreaterThan(beforeSwrCount);
    await Promise.all(waitUntilCalls);

    const afterSwr = await isolateB.getOrFetch(
      "forecast:msp",
      { ttlMs: 10_000, swrMs: 20_000, waitUntil },
      async () => ({ msg: "should-not-fetch-2", ok: true })
    );
    expect(afterSwr).toEqual({ value: { msg: "refreshed-v2", ok: true }, cacheStatus: "HIT" });
  });

  it("supports resolveTtl short-TTL degraded caching and non-mutating peek()", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));
    const cache = new ServerCache<{ degraded: boolean; v: number }>({ bypassInTest: false });
    let calls = 0;

    expect(await cache.peek("obs:msp")).toBeNull();

    const first = await cache.getOrFetch(
      "obs:msp",
      {
        ttlMs: 180_000,
        resolveTtl: (val) =>
          val.degraded ? { ttlMs: 45_000, swrMs: 15_000 } : { ttlMs: 180_000, swrMs: 300_000 },
      },
      async () => ({ degraded: true, v: ++calls })
    );
    expect(first).toEqual({ value: { degraded: true, v: 1 }, cacheStatus: "MISS" });
    expect(await cache.peek("obs:msp")).toEqual({
      value: { degraded: true, v: 1 },
      cacheStatus: "HIT",
    });

    vi.advanceTimersByTime(50_000);
    expect(await cache.peek("obs:msp")).toEqual({
      value: { degraded: true, v: 1 },
      cacheStatus: "STALE",
    });

    vi.advanceTimersByTime(20_000);
    expect(await cache.peek("obs:msp")).toBeNull();
  });

  it("never shares cross-request in-flight promises on Cloudflare Workers edge caches even if a prior request never settles", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T13:37:00Z"));

    const edgeStore = new Map<string, Response>();
    const mockEdgeCache = {
      async match(req: Request | string) {
        const found = edgeStore.get(typeof req === "string" ? req : req.url);
        return found ? found.clone() : undefined;
      },
      async put(req: Request | string, res: Response) {
        edgeStore.set(typeof req === "string" ? req : req.url, res.clone());
      },
    };
    const jsonCodec = {
      namespace: "json",
      serialize: (v: { v: number }) => ({
        body: JSON.stringify(v),
        contentType: "application/json",
      }),
      deserialize: (res: Response) => res.json() as Promise<{ v: number }>,
    };

    const cache = new ServerCache<{ v: number }>({
      bypassInTest: false,
      edgeCodec: jsonCodec,
      edgeCache: mockEdgeCache,
    });

    // Request 1 hangs forever (simulates a Cloudflare Workers request terminated mid-fetch)
    let calls = 0;
    void cache.getOrFetch("winter-map:msp", { ttlMs: 10_000, swrMs: 30_000 }, () => {
      calls += 1;
      return new Promise<{ v: number }>(() => undefined);
    });

    // Request 2 must NOT await Request 1's orphaned promise — it fetches independently and populates L1/L2
    const second = await cache.getOrFetch(
      "winter-map:msp",
      { ttlMs: 10_000, swrMs: 30_000 },
      async () => {
        calls += 1;
        return { v: 2 };
      }
    );
    expect(second).toEqual({ value: { v: 2 }, cacheStatus: "MISS" });
    expect(calls).toBe(2);

    // Move into SWR window: first STALE request spawns an orphaned background refresh;
    // immediate second STALE request respects cooldown, then recovers after 15s cooldown expires.
    vi.advanceTimersByTime(15_000);
    let bgCalls = 0;
    const stale1 = await cache.getOrFetch(
      "winter-map:msp",
      { ttlMs: 10_000, swrMs: 30_000 },
      () => {
        bgCalls += 1;
        return new Promise<{ v: number }>(() => undefined);
      }
    );
    const stale2 = await cache.getOrFetch(
      "winter-map:msp",
      { ttlMs: 10_000, swrMs: 30_000 },
      async () => {
        bgCalls += 1;
        return { v: 3 };
      }
    );
    expect(stale1.cacheStatus).toBe("STALE");
    expect(stale2.cacheStatus).toBe("STALE");
    expect(bgCalls).toBe(1);

    vi.advanceTimersByTime(16_000);
    const stale3 = await cache.getOrFetch(
      "winter-map:msp",
      { ttlMs: 10_000, swrMs: 30_000 },
      async () => {
        bgCalls += 1;
        return { v: 4 };
      }
    );
    expect(stale3.cacheStatus).toBe("STALE");
    expect(bgCalls).toBe(2);
    await Promise.resolve();
    await Promise.resolve();

    const fresh = await cache.getOrFetch(
      "winter-map:msp",
      { ttlMs: 10_000, swrMs: 30_000 },
      async () => ({
        v: 99,
      })
    );
    expect(fresh).toEqual({ value: { v: 4 }, cacheStatus: "HIT" });
  });
});
