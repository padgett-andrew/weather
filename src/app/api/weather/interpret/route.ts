import type { AiBriefing } from "@/lib/types/weather";
import {
  answerForecastQuestion,
  generateForecastBriefing,
  isGeminiConfigured,
} from "@/providers/gemini/client";
import { ProviderError } from "@/providers/http";
import {
  BodyTooLargeError,
  checkEdgeOrLocalRateLimit,
  createSlidingWindowLimiter,
  getClientKey,
  readBoundedJsonBody,
} from "@/server/http-guards";
import {
  getRequestWaitUntil,
  peekJsonRouteCache,
  type WeatherWorkerEnv,
  withJsonRouteCache,
} from "@/services/application/server-cache";
import { assembleServerWeatherSnapshot } from "@/services/application/server-snapshot";
import { aiInterpretRequestSchema } from "@/services/domain/ai-context";

export { getClientKey };

const BRIEFING_TTL_MS = 900_000;
const BRIEFING_SWR_MS = 900_000;
const BRIEFING_CACHE_CONTROL = "public, max-age=300, s-maxage=900, stale-while-revalidate=900";
const MAX_INTERPRET_BODY_BYTES = 16 * 1024;
const QA_RETRY_AFTER_SEC = 60;

const qaLocalLimiter = createSlidingWindowLimiter({
  windowMs: 10 * 60_000,
  maxRequests: 15,
  bucketCap: 500,
});

export function checkQaRateLimit(
  clientKey: string,
  now = Date.now(),
  bypassInTest = true
): { allowed: boolean; retryAfterSec: number } {
  return qaLocalLimiter.check(clientKey, now, bypassInTest);
}

export function resetQaRateLimits(): void {
  qaLocalLimiter.reset();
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
  target: BriefingRequestTarget,
  env?: WeatherWorkerEnv
): Promise<Response> {
  if (!isGeminiConfigured(env)) {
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
    const { briefing, model } = await generateForecastBriefing(snapshotText, env);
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

  const rateCheck = await checkEdgeOrLocalRateLimit({
    binding: env?.AI_RATE_LIMITER,
    localLimiter: qaLocalLimiter,
    key: `ai:${getClientKey(request)}`,
    retryAfterSec: QA_RETRY_AFTER_SEC,
  });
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

export async function POST(request: Request, env?: WeatherWorkerEnv) {
  let rawBody: unknown;
  try {
    rawBody = await readBoundedJsonBody(request, MAX_INTERPRET_BODY_BYTES);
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
    return handleBriefingRequest(request, { lat, lon, office, timezone, stations }, env);
  }

  if (!isGeminiConfigured(env)) {
    return Response.json(
      { error: "GEMINI_API_KEY is not configured in the server environment." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rateCheck = await checkEdgeOrLocalRateLimit({
    binding: env?.AI_RATE_LIMITER,
    localLimiter: qaLocalLimiter,
    key: `ai:${getClientKey(request)}`,
    retryAfterSec: QA_RETRY_AFTER_SEC,
  });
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
    const { answer, model } = await answerForecastQuestion(snapshotText, question!, history, env);
    return Response.json(
      { mode: "qa", answer, model, fetchedAt: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}
