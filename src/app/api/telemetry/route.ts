import { z } from "zod";
import { getRequestClientIp, isTestEnvironment } from "@/services/application/request-context";

const MAX_TELEMETRY_BODY_BYTES = 4 * 1024;
const TELEMETRY_WINDOW_MS = 60_000;
const TELEMETRY_MAX_REQUESTS = 60;
const TELEMETRY_BUCKET_CAP = 500;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const telemetryRateBuckets = new Map<string, number[]>();

class BodyTooLargeError extends Error {
  constructor() {
    super("Telemetry body exceeds maximum size");
  }
}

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

function isTrustProxyEnabled(): boolean {
  const raw = process.env.TRUST_PROXY?.trim().toLowerCase();
  return raw === "true" || raw === "1";
}

function getTelemetryClientKey(request: Request): string {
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

export function checkTelemetryRateLimit(
  clientKey: string,
  now = Date.now(),
  bypassInTest = true
): { readonly allowed: boolean; readonly retryAfterSec: number } {
  if (bypassInTest && isTestEnvironment()) {
    return { allowed: true, retryAfterSec: 0 };
  }

  const cutoff = now - TELEMETRY_WINDOW_MS;
  const existing = (telemetryRateBuckets.get(clientKey) ?? []).filter((ts) => ts > cutoff);

  if (existing.length >= TELEMETRY_MAX_REQUESTS) {
    telemetryRateBuckets.set(clientKey, existing);
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + TELEMETRY_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  existing.push(now);
  telemetryRateBuckets.delete(clientKey);
  telemetryRateBuckets.set(clientKey, existing);

  while (telemetryRateBuckets.size > TELEMETRY_BUCKET_CAP) {
    const oldestKey = telemetryRateBuckets.keys().next().value;
    if (oldestKey === undefined) break;
    telemetryRateBuckets.delete(oldestKey);
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function resetTelemetryRateLimits(): void {
  telemetryRateBuckets.clear();
}

async function readBoundedTelemetryJson(request: Request): Promise<unknown> {
  const declaredLen = request.headers.get("content-length");
  if (declaredLen !== null) {
    const parsedLen = Number(declaredLen);
    if (Number.isFinite(parsedLen) && parsedLen > MAX_TELEMETRY_BODY_BYTES) {
      throw new BodyTooLargeError();
    }
  }

  if (!request.body) {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_TELEMETRY_BODY_BYTES) {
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
      if (totalBytes > MAX_TELEMETRY_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new BodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder().decode(combined);
  return JSON.parse(text) as unknown;
}

export async function POST(request: Request): Promise<Response> {
  const rate = checkTelemetryRateLimit(getTelemetryClientKey(request));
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
    rawBody = await readBoundedTelemetryJson(request);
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
