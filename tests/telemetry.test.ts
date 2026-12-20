import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkTelemetryRateLimit,
  POST as postTelemetry,
  resetTelemetryRateLimits,
} from "@/app/api/telemetry/route";
import { classifyWebVitalRating } from "@/lib/telemetry";
import { createWeatherApiApp } from "@/server/app";

describe("POST /api/telemetry endpoint and rating classification", () => {
  afterEach(() => {
    resetTelemetryRateLimits();
    vi.restoreAllMocks();
  });

  it("accepts valid error and vital beacons via Hono app, logs structured JSON without PII, and returns 204", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const app = createWeatherApiApp();

    const errRes = await app.request("https://weather.apadgett.com/api/telemetry", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "cf-connecting-ip": "203.0.113.42",
      },
      body: JSON.stringify({
        type: "error",
        source: "boundary",
        panel: "Radar",
        name: "TypeError",
        message: "Cannot read properties of null",
        stack: "TypeError: boom\n  at RadarMap",
        path: "/",
        viewport: { width: 390, height: 844 },
      }),
    });

    expect(errRes.status).toBe(204);
    expect(errRes.headers.get("Cache-Control")).toBe("no-store");
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const loggedError = JSON.parse(String(errorSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(loggedError).toMatchObject({
      level: "error",
      event: "client_error",
      source: "boundary",
      panel: "Radar",
      name: "TypeError",
      message: "Cannot read properties of null",
      path: "/",
      viewport: { width: 390, height: 844 },
    });
    expect(JSON.stringify(loggedError)).not.toContain("203.0.113.42");

    const vitalRes = await app.request("https://weather.apadgett.com/api/telemetry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "vital",
        name: "LCP",
        value: 1420,
        rating: "good",
        path: "/",
        viewport: { width: 1280, height: 800 },
      }),
    });

    expect(vitalRes.status).toBe(204);
    expect(vitalRes.headers.get("Cache-Control")).toBe("no-store");
    expect(logSpy).toHaveBeenCalledTimes(1);
    const loggedVital = JSON.parse(String(logSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(loggedVital).toMatchObject({
      level: "info",
      event: "client_vital",
      name: "LCP",
      value: 1420,
      rating: "good",
      path: "/",
    });
  });

  it("rejects malformed JSON, unexpected PII fields, query-bearing paths, and oversized bodies", async () => {
    const badJson = await postTelemetry(
      new Request("https://weather.apadgett.com/api/telemetry", {
        method: "POST",
        body: "{not-json",
      })
    );
    expect(badJson.status).toBe(400);

    const extraPiiField = await postTelemetry(
      new Request("https://weather.apadgett.com/api/telemetry", {
        method: "POST",
        body: JSON.stringify({
          type: "vital",
          name: "CLS",
          value: 0.02,
          rating: "good",
          path: "/",
          email: "user@example.com",
        }),
      })
    );
    expect(extraPiiField.status).toBe(400);

    const queryInPath = await postTelemetry(
      new Request("https://weather.apadgett.com/api/telemetry", {
        method: "POST",
        body: JSON.stringify({
          type: "vital",
          name: "INP",
          value: 80,
          rating: "good",
          path: "/?lat=44.9778&lon=-93.265",
        }),
      })
    );
    expect(queryInPath.status).toBe(400);

    const oversized = await postTelemetry(
      new Request("https://weather.apadgett.com/api/telemetry", {
        method: "POST",
        body: JSON.stringify({
          type: "error",
          message: "x".repeat(5000),
        }),
      })
    );
    expect(oversized.status).toBe(413);
    expect(oversized.headers.get("Cache-Control")).toBe("no-store");
  });

  it("enforces sliding-window telemetry rate limits and classifies LCP/CLS/INP thresholds accurately", () => {
    const start = 1_700_000_000_000;
    for (let i = 0; i < 60; i += 1) {
      expect(checkTelemetryRateLimit("client-a", start + i, false).allowed).toBe(true);
    }
    const blocked = checkTelemetryRateLimit("client-a", start + 1000, false);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
    expect(checkTelemetryRateLimit("client-b", start + 1000, false).allowed).toBe(true);
    expect(checkTelemetryRateLimit("client-a", start + 61_000, false).allowed).toBe(true);

    expect(classifyWebVitalRating("LCP", 1800)).toBe("good");
    expect(classifyWebVitalRating("LCP", 3200)).toBe("needs-improvement");
    expect(classifyWebVitalRating("LCP", 4500)).toBe("poor");
    expect(classifyWebVitalRating("CLS", 0.05)).toBe("good");
    expect(classifyWebVitalRating("CLS", 0.18)).toBe("needs-improvement");
    expect(classifyWebVitalRating("CLS", 0.3)).toBe("poor");
    expect(classifyWebVitalRating("INP", 120)).toBe("good");
    expect(classifyWebVitalRating("INP", 350)).toBe("needs-improvement");
    expect(classifyWebVitalRating("INP", 650)).toBe("poor");
  });
});
