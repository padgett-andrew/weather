import { isTestEnvironment, type RateLimitBinding } from "@/services/application/request-context";

export class BodyTooLargeError extends Error {
  constructor(message = "Request body exceeds maximum size") {
    super(message);
    this.name = "BodyTooLargeError";
  }
}

/**
 * Extracts client IP strictly from Cloudflare's trusted `cf-connecting-ip` header.
 * Ignores spoofable `X-Forwarded-For` / `X-Real-IP` headers.
 */
export function getClientKey(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  return cfIp || "anonymous";
}

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly retryAfterSec: number;
}

export interface SlidingWindowLimiter {
  check(clientKey: string, now?: number, bypassInTest?: boolean): RateLimitDecision;
  reset(): void;
}

export function createSlidingWindowLimiter(config: {
  readonly windowMs: number;
  readonly maxRequests: number;
  readonly bucketCap?: number;
}): SlidingWindowLimiter {
  const buckets = new Map<string, number[]>();
  const cap = config.bucketCap ?? 500;

  return {
    check(clientKey: string, now = Date.now(), bypassInTest = true): RateLimitDecision {
      if (bypassInTest && isTestEnvironment()) {
        return { allowed: true, retryAfterSec: 0 };
      }

      const cutoff = now - config.windowMs;
      const existing = (buckets.get(clientKey) ?? []).filter((ts) => ts > cutoff);

      if (existing.length >= config.maxRequests) {
        buckets.set(clientKey, existing);
        const oldest = existing[0] ?? now;
        const retryAfterSec = Math.max(1, Math.ceil((oldest + config.windowMs - now) / 1000));
        return { allowed: false, retryAfterSec };
      }

      existing.push(now);
      buckets.delete(clientKey);
      buckets.set(clientKey, existing);

      while (buckets.size > cap) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey === undefined) break;
        buckets.delete(oldestKey);
      }

      return { allowed: true, retryAfterSec: 0 };
    },
    reset(): void {
      buckets.clear();
    },
  };
}

/**
 * Enforces Cloudflare Workers `ratelimits` binding when available, falling back
 * to the in-isolate sliding-window guard in local dev / unit tests.
 */
export async function checkEdgeOrLocalRateLimit(params: {
  readonly binding?: RateLimitBinding;
  readonly localLimiter: SlidingWindowLimiter;
  readonly key: string;
  readonly retryAfterSec: number;
  readonly bypassInTest?: boolean;
}): Promise<RateLimitDecision> {
  if (params.binding && typeof params.binding.limit === "function") {
    try {
      const outcome = await params.binding.limit({ key: params.key });
      if (!outcome.success) {
        return { allowed: false, retryAfterSec: params.retryAfterSec };
      }
      return { allowed: true, retryAfterSec: 0 };
    } catch {
      // Fall through to local sliding-window limiter if edge binding throws
    }
  }
  return params.localLimiter.check(params.key, Date.now(), params.bypassInTest ?? true);
}

/**
 * Streams and parses a JSON request body while strictly enforcing a hard byte limit.
 */
export async function readBoundedJsonBody(request: Request, maxBytes: number): Promise<unknown> {
  const declaredLen = request.headers.get("content-length");
  if (declaredLen !== null) {
    const parsedLen = Number(declaredLen);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      throw new BodyTooLargeError();
    }
  }

  if (!request.body) {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new BodyTooLargeError();
    }
    return JSON.parse(text) as unknown;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new BodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(merged)) as unknown;
}

function parseOriginHeader(raw: string | null): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/**
 * Prevents external sites from hotlinking `/api/tiles/basemap/*` and burning
 * Cloudflare Worker requests or CARTO quota.
 */
export function isSameOriginTileRequest(request: Request): boolean {
  const reqOrigin = parseOriginHeader(request.url);
  if (!reqOrigin) return false;

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (
    secFetchSite &&
    secFetchSite !== "same-origin" &&
    secFetchSite !== "same-site" &&
    secFetchSite !== "none"
  ) {
    return false;
  }

  const originHeader = request.headers.get("origin");
  if (originHeader !== null) {
    const parsedOrigin = parseOriginHeader(originHeader);
    if (!parsedOrigin || parsedOrigin !== reqOrigin) return false;
  }

  const refererHeader = request.headers.get("referer");
  if (refererHeader !== null) {
    const parsedReferer = parseOriginHeader(refererHeader);
    if (!parsedReferer || parsedReferer !== reqOrigin) return false;
  }

  // In production, require at least one same-origin browser signal (Origin, Referer, or Sec-Fetch-Site)
  if (!isTestEnvironment() && originHeader === null && refererHeader === null && !secFetchSite) {
    return false;
  }

  return true;
}
