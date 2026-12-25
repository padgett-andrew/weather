import { z } from "zod";
import {
  BodyTooLargeError,
  checkEdgeOrLocalRateLimit,
  createSlidingWindowLimiter,
  getClientKey,
  readBoundedJsonBody,
} from "@/server/http-guards";
import type { WeatherWorkerEnv } from "@/services/application/request-context";

const MAX_TELEMETRY_BODY_BYTES = 4 * 1024;
const TELEMETRY_RETRY_AFTER_SEC = 60;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const telemetryLocalLimiter = createSlidingWindowLimiter({
  windowMs: 60_000,
  maxRequests: 60,
  bucketCap: 500,
});

const safePathSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^\/[A-Za-z0-9/_-]*$/, "Path must be a normalized pathname");

const viewportSchema = z
  .object({
    width: z.number().int().min(1).max(16384),
    height: z.number().int().min(1).max(16384),
  })
  .strict()
  .optional();

const errorBeaconSchema = z
  .object({
    type: z.literal("error"),
    source: z.enum(["window", "unhandledrejection", "boundary"]).default("window"),
    panel: z.string().trim().min(1).max(60).optional(),
    name: z.string().trim().min(1).max(80).default("Error"),
    message: z.string().trim().min(1).max(300),
    stack: z.string().max(1200).optional(),
    path: safePathSchema.default("/"),
    viewport: viewportSchema,
  })
  .strict();

const vitalBeaconSchema = z
  .object({
    type: z.literal("vital"),
    name: z.enum(["LCP", "CLS", "INP"]),
    value: z.number().finite().min(0).max(600_000),
    rating: z.enum(["good", "needs-improvement", "poor"]),
    path: safePathSchema.default("/"),
    viewport: viewportSchema,
  })
  .strict();

const telemetryBeaconSchema = z.discriminatedUnion("type", [errorBeaconSchema, vitalBeaconSchema]);

export function checkTelemetryRateLimit(
  clientKey: string,
  now = Date.now(),
  bypassInTest = true
): { readonly allowed: boolean; readonly retryAfterSec: number } {
  return telemetryLocalLimiter.check(clientKey, now, bypassInTest);
}

export function resetTelemetryRateLimits(): void {
  telemetryLocalLimiter.reset();
}

export async function POST(request: Request, env?: WeatherWorkerEnv): Promise<Response> {
  const rate = await checkEdgeOrLocalRateLimit({
    binding: env?.TELEMETRY_RATE_LIMITER,
    localLimiter: telemetryLocalLimiter,
    key: `telemetry:${getClientKey(request)}`,
    retryAfterSec: TELEMETRY_RETRY_AFTER_SEC,
  });
  if (!rate.allowed) {
    return Response.json(
      { error: "Rate limit exceeded" },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(rate.retryAfterSec),
        },
      }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await readBoundedJsonBody(request, MAX_TELEMETRY_BODY_BYTES);
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      return Response.json(
        { error: "Telemetry payload too large" },
        { status: 413, headers: NO_STORE_HEADERS }
      );
    }
    return Response.json(
      { error: "Invalid telemetry JSON" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = telemetryBeaconSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid telemetry payload" },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const beacon = parsed.data;
  const timestamp = new Date().toISOString();

  if (beacon.type === "error") {
    console.error(
      JSON.stringify({
        level: "error",
        event: "client_error",
        source: beacon.source,
        ...(beacon.panel ? { panel: beacon.panel } : {}),
        name: beacon.name,
        message: beacon.message,
        ...(beacon.stack ? { stack: beacon.stack } : {}),
        path: beacon.path,
        ...(beacon.viewport ? { viewport: beacon.viewport } : {}),
        timestamp,
      })
    );
  } else {
    console.log(
      JSON.stringify({
        level: "info",
        event: "client_vital",
        name: beacon.name,
        value: beacon.value,
        rating: beacon.rating,
        path: beacon.path,
        ...(beacon.viewport ? { viewport: beacon.viewport } : {}),
        timestamp,
      })
    );
  }

  return new Response(null, { status: 204, headers: NO_STORE_HEADERS });
}
