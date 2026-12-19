import type { AiBriefing } from "@/lib/types/weather";
import {
  answerForecastQuestion,
  generateForecastBriefing,
  isGeminiConfigured,
} from "@/providers/gemini/client";
import { ProviderError } from "@/providers/http";
import {
  getRequestClientIp,
  getRequestWaitUntil,
  isTestEnvironment,
  peekJsonRouteCache,
  withJsonRouteCache,
} from "@/services/application/server-cache";
import { assembleServerWeatherSnapshot } from "@/services/application/server-snapshot";
import { aiInterpretRequestSchema } from "@/services/domain/ai-context";

const BRIEFING_TTL_MS = 900_000;
const BRIEFING_SWR_MS = 900_000;
const BRIEFING_CACHE_CONTROL = "public, max-age=300, s-maxage=900, stale-while-revalidate=900";
const MAX_INTERPRET_BODY_BYTES = 16 * 1024;

const QA_WINDOW_MS = 10 * 60_000;
const QA_MAX_REQUESTS = 15;
const QA_BUCKET_CAP = 500;

const qaRateBuckets = new Map<string, number[]>();

class BodyTooLargeError extends Error {
  constructor() {
    super("Request body exceeds maximum size");
  }
}

function isTrustProxyEnabled(): boolean {
  const raw = process.env.TRUST_PROXY?.trim().toLowerCase();
  return raw === "true" || raw === "1";
}

export function getClientKey(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  if (isTrustProxyEnabled()) {
    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;
    const xff = request.headers.get("x-forwarded-for");
    if (xff) {
      const hops = xff
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const rightmost = hops[hops.length - 1];
      if (rightmost) return rightmost;
    }
  }

  const socketIp = getRequestClientIp(request)?.trim();
  if (socketIp) return socketIp;

  return "anonymous";
}

/**
 * Lightweight sliding-window isolate burst guard for AI interpretation requests
 * (uncached briefings and interactive Q&A), complementing Cloudflare Edge Rate Limiting.
 */
export function checkQaRateLimit(
  clientKey: string,
  now = Date.now(),
  bypassInTest = true
): { allowed: boolean; retryAfterSec: number } {
  if (bypassInTest && isTestEnvironment()) {
    return { allowed: true, retryAfterSec: 0 };
  }

  const cutoff = now - QA_WINDOW_MS;
  const existing = (qaRateBuckets.get(clientKey) ?? []).filter((ts) => ts > cutoff);

  if (existing.length >= QA_MAX_REQUESTS) {
    qaRateBuckets.set(clientKey, existing);
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + QA_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  existing.push(now);
  qaRateBuckets.delete(clientKey);
  qaRateBuckets.set(clientKey, existing);

  while (qaRateBuckets.size > QA_BUCKET_CAP) {
    const oldestKey = qaRateBuckets.keys().next().value;
    if (oldestKey === undefined) break;
    qaRateBuckets.delete(oldestKey);
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function resetQaRateLimits(): void {
  qaRateBuckets.clear();
}

async function readBoundedJsonBody(request: Request): Promise<unknown> {
  const declaredLen = request.headers.get("content-length");
  if (declaredLen !== null) {
    const parsedLen = Number(declaredLen);
    if (Number.isFinite(parsedLen) && parsedLen > MAX_INTERPRET_BODY_BYTES) {
      throw new BodyTooLargeError();
    }
  }

  if (!request.body) {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_INTERPRET_BODY_BYTES) {
      throw new BodyTooLargeError();
    }
    return JSON.parse(text) as unknown;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_INTERPRET_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(merged)) as unknown;
}

interface CachedBriefingPayload {
  readonly mode: "briefing";
  readonly briefing: AiBriefing;
  readonly model: string;
  readonly fetchedAt: string;
}

interface CachedBriefingEnvelope {
  readonly payload: CachedBriefingPayload;
  readonly degraded: boolean;
}

export interface BriefingRequestTarget {
  readonly lat: number;
  readonly lon: number;
  readonly office?: string;
  readonly timezone?: string;
  readonly stations?: readonly string[];
}

function buildBriefingResponse(envelope: CachedBriefingEnvelope, cacheStatus: string): Response {
  return Response.json(envelope.payload, {
    headers: {
      "Cache-Control": envelope.degraded ? "no-store" : BRIEFING_CACHE_CONTROL,
      "X-Cache": cacheStatus,
    },
  });
}

function rateLimitResponse(retryAfterSec: number): Response {
  return Response.json(
    { error: "Too many AI forecast requests. Please wait a few minutes and try again." },
    {
      status: 429,
      headers: {
        "Cache-Control": "no-store",
        "Retry-After": String(retryAfterSec),
      },
    }
  );
}

function errorResponse(err: unknown): Response {
  if (err instanceof ProviderError) {
    return Response.json(
      { error: err.message },
      { status: err.status ?? 502, headers: { "Cache-Control": "no-store" } }
    );
  }
  return Response.json(
    { error: "Failed to generate AI interpretation" },
    { status: 502, headers: { "Cache-Control": "no-store" } }
  );
}

export async function handleBriefingRequest(
  request: Request,
  target: BriefingRequestTarget
): Promise<Response> {
  if (!isGeminiConfigured()) {
    return Response.json(
      { error: "GEMINI_API_KEY is not configured in the server environment." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { lat, lon, office, timezone, stations } = target;
  const stationPart = stations && stations.length > 0 ? stations.join(",") : "auto";
  const cacheKey = `interpret:briefing:${lat.toFixed(2)},${lon.toFixed(2)}:${office ?? "auto"}:${timezone ?? "auto"}:${stationPart}`;
  const waitUntil = getRequestWaitUntil(request);

  const computeBriefing = async (): Promise<CachedBriefingEnvelope> => {
    const { snapshotText, degradedSources } = await assembleServerWeatherSnapshot({
      lat,
      lon,
      office,
      timezone,
      stations,
      waitUntil,
    });
    const { briefing, model } = await generateForecastBriefing(snapshotText);
    return {
      payload: {
        mode: "briefing",
        briefing,
        model,
        fetchedAt: new Date().toISOString(),
      },
      degraded: degradedSources.length > 0,
    };
  };

  // Check cache BEFORE rate-limiting so warm briefing hits never burn quota
  const cached = await peekJsonRouteCache<CachedBriefingEnvelope>(cacheKey);
  if (cached) {
    if (cached.cacheStatus === "STALE") {
      const refresh = withJsonRouteCache<CachedBriefingEnvelope>(
        cacheKey,
        {
          ttlMs: BRIEFING_TTL_MS,
          swrMs: BRIEFING_SWR_MS,
          shouldCache: (entry) => !entry.degraded,
          waitUntil,
        },
        computeBriefing
      ).catch(() => undefined);
      waitUntil?.(refresh);
    }
    return buildBriefingResponse(cached.value, cached.cacheStatus);
  }

  const rateCheck = checkQaRateLimit(getClientKey(request));
  if (!rateCheck.allowed) {
    return rateLimitResponse(rateCheck.retryAfterSec);
  }

  try {
    const { value: envelope, cacheStatus } = await withJsonRouteCache<CachedBriefingEnvelope>(
      cacheKey,
      {
        ttlMs: BRIEFING_TTL_MS,
        swrMs: BRIEFING_SWR_MS,
        shouldCache: (entry) => !entry.degraded,
        waitUntil,
      },
      computeBriefing
    );
    return buildBriefingResponse(envelope, cacheStatus);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await readBoundedJsonBody(request);
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      return Response.json(
        { error: "Request body too large" },
        { status: 413, headers: { "Cache-Control": "no-store" } }
      );
    }
    return Response.json(
      { error: "Invalid JSON body" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = aiInterpretRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid interpret request payload" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { mode, lat, lon, office, timezone, stations, question, history } = parsed.data;

  if (mode === "qa" && !question) {
    return Response.json(
      { error: "A question is required for qa mode" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (mode === "briefing") {
    return handleBriefingRequest(request, { lat, lon, office, timezone, stations });
  }

  if (!isGeminiConfigured()) {
    return Response.json(
      { error: "GEMINI_API_KEY is not configured in the server environment." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rateCheck = checkQaRateLimit(getClientKey(request));
  if (!rateCheck.allowed) {
    return rateLimitResponse(rateCheck.retryAfterSec);
  }

  const waitUntil = getRequestWaitUntil(request);

  try {
    const { snapshotText } = await assembleServerWeatherSnapshot({
      lat,
      lon,
      office,
      timezone,
      stations,
      waitUntil,
    });
    const { answer, model } = await answerForecastQuestion(snapshotText, question!, history);
    return Response.json(
      { mode: "qa", answer, model, fetchedAt: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}
