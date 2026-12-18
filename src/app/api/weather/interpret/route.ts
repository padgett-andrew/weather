import {
  answerForecastQuestion,
  generateForecastBriefing,
  isGeminiConfigured,
} from "@/providers/gemini/client";
import { ProviderError } from "@/providers/http";
import {
  aiInterpretRequestSchema,
  type AiBriefing,
} from "@/services/ai-context";
import {
  getRequestWaitUntil,
  withJsonRouteCache,
} from "@/services/server-cache";
import { assembleServerWeatherSnapshot } from "@/services/server-snapshot";

const BRIEFING_TTL_MS = 900_000;
const BRIEFING_SWR_MS = 900_000;

const QA_WINDOW_MS = 10 * 60_000;
const QA_MAX_REQUESTS = 15;
const QA_BUCKET_CAP = 500;

const qaRateBuckets = new Map<string, number[]>();

function isTestEnvironment(): boolean {
  return process.env.NODE_ENV === "test" || process.env.VITEST === "true";
}

function getClientKey(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const xff = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (xff) return xff;
  return "anonymous";
}

/**
 * Lightweight sliding-window isolate burst guard for interactive Q&A requests
 * (complements Cloudflare WAF / Edge Rate Limiting rules in production).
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

interface CachedBriefingPayload {
  readonly mode: "briefing";
  readonly briefing: AiBriefing;
  readonly model: string;
  readonly fetchedAt: string;
}

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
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

  const { mode, lat, lon, office, timezone, stations, question, history } =
    parsed.data;

  if (mode === "qa" && !question) {
    return Response.json(
      { error: "A question is required for qa mode" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!isGeminiConfigured()) {
    return Response.json(
      { error: "GEMINI_API_KEY is not configured in the server environment." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const waitUntil = getRequestWaitUntil(request);

  try {
    if (mode === "briefing") {
      const stationPart =
        stations && stations.length > 0 ? stations.join(",") : "auto";
      const cacheKey = `interpret:briefing:${lat.toFixed(2)},${lon.toFixed(2)}:${office ?? "auto"}:${timezone ?? "auto"}:${stationPart}`;

      const { value: payload, cacheStatus } =
        await withJsonRouteCache<CachedBriefingPayload>(
          cacheKey,
          {
            ttlMs: BRIEFING_TTL_MS,
            swrMs: BRIEFING_SWR_MS,
            waitUntil,
          },
          async () => {
            const { snapshotText } = await assembleServerWeatherSnapshot({
              lat,
              lon,
              office,
              timezone,
              stations,
              waitUntil,
            });
            const { briefing, model } = await generateForecastBriefing(snapshotText);
            return {
              mode: "briefing",
              briefing,
              model,
              fetchedAt: new Date().toISOString(),
            };
          }
        );

      return Response.json(payload, {
        headers: {
          "Cache-Control":
            "public, max-age=300, s-maxage=900, stale-while-revalidate=900",
          "X-Cache": cacheStatus,
        },
      });
    }

    const rateCheck = checkQaRateLimit(getClientKey(request));
    if (!rateCheck.allowed) {
      return Response.json(
        { error: "Too many forecast questions. Please wait a few minutes and try again." },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(rateCheck.retryAfterSec),
          },
        }
      );
    }

    const { snapshotText } = await assembleServerWeatherSnapshot({
      lat,
      lon,
      office,
      timezone,
      stations,
      waitUntil,
    });
    const { answer, model } = await answerForecastQuestion(
      snapshotText,
      question!,
      history
    );
    return Response.json(
      { mode: "qa", answer, model, fetchedAt: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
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
}
