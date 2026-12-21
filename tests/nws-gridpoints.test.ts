import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchNwsGridpointSnow, parseNwsValidTimeInterval } from "@/providers/nws/gridpoints";

describe("NWS gridpoints snowfall & ice provider", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses ISO-8601 validTime intervals cleanly and rejects malformed strings", () => {
    const iv = parseNwsValidTimeInterval("2026-12-23T06:00:00+00:00/PT6H");
    expect(iv).toEqual({
      startMs: Date.parse("2026-12-23T06:00:00Z"),
      endMs: Date.parse("2026-12-23T12:00:00Z"),
    });

    const multiDay = parseNwsValidTimeInterval("2026-12-23T00:00:00Z/P1DT6H");
    expect(multiDay?.endMs).toBe(Date.parse("2026-12-24T06:00:00Z"));

    expect(parseNwsValidTimeInterval("bad")).toBeNull();
    expect(parseNwsValidTimeInterval("2026-12-23T06:00:00Z/PT0H")).toBeNull();
  });

  it("computes 96h official snowfall, QPF, implied SLR, peak window, and local daily totals with User-Agent", async () => {
    const nowMs = Date.parse("2026-12-21T00:00:00Z");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        properties: {
          updateTime: "2026-12-20T23:20:00+00:00",
          snowfallAmount: {
            uom: "wmoUnit:mm",
            values: [
              { validTime: "2026-12-23T06:00:00+00:00/PT6H", value: 25.4 },
              { validTime: "2026-12-23T12:00:00+00:00/PT6H", value: 66.04 },
              { validTime: "2026-12-23T18:00:00+00:00/PT6H", value: 53.34 },
              { validTime: "2026-12-24T00:00:00+00:00/PT6H", value: 27.94 },
              { validTime: "2026-12-24T06:00:00+00:00/PT6H", value: 5.08 },
              // Outside 96h window (ignored)
              { validTime: "2026-12-26T00:00:00+00:00/PT6H", value: 100.0 },
            ],
          },
          iceAccumulation: {
            uom: "wmoUnit:mm",
            values: [
              { validTime: "2026-12-23T06:00:00+00:00/PT6H", value: 0 },
              { validTime: "2026-12-23T12:00:00+00:00/PT6H", value: 0 },
            ],
          },
          quantitativePrecipitation: {
            uom: "wmoUnit:mm",
            values: [
              { validTime: "2026-12-23T06:00:00+00:00/PT6H", value: 2.54 },
              { validTime: "2026-12-23T12:00:00+00:00/PT6H", value: 4.572 },
              { validTime: "2026-12-23T18:00:00+00:00/PT6H", value: 3.048 },
              { validTime: "2026-12-24T00:00:00+00:00/PT6H", value: 1.524 },
              { validTime: "2026-12-24T06:00:00+00:00/PT6H", value: 0.254 },
            ],
          },
        },
      })
    );

    const summary = await fetchNwsGridpointSnow("MPX", 107, 71, "America/Chicago", nowMs);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [reqUrl, reqInit] = fetchSpy.mock.calls[0]!;
    expect(String(reqUrl)).toBe("https://api.weather.gov/gridpoints/MPX/107,71");
    const headers = (reqInit?.headers ?? {}) as Record<string, string>;
    expect(headers["User-Agent"]).toBeTruthy();

    expect(summary.office).toBe("MPX");
    expect(summary.totalSnow96hIn).toBe(7);
    expect(summary.totalIce96hIn).toBe(0);
    expect(summary.totalQpf96hIn).toBe(0.47);
    expect(summary.impliedSlr).toBe(14.9);
    expect(summary.peakWindowStartIso).toBe("2026-12-23T12:00:00.000Z");
    expect(summary.peakWindowSnowIn).toBe(2.6);

    // 2026-12-23T06Z..2026-12-24T06Z is all Wednesday Dec 23 in America/Chicago (UTC-6)
    const wed = summary.daily.find((d) => d.date === "2026-12-23");
    const thu = summary.daily.find((d) => d.date === "2026-12-24");
    expect(wed?.snowIn).toBe(6.8);
    expect(thu?.snowIn).toBe(0.2);
  });

  it("preserves null values when NWS series are missing or all-null", async () => {
    const nowMs = Date.parse("2026-12-21T00:00:00Z");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        properties: {
          updateTime: null,
          snowfallAmount: {
            uom: "wmoUnit:mm",
            values: [{ validTime: "2026-12-22T06:00:00Z/PT6H", value: null }],
          },
        },
      })
    );

    const summary = await fetchNwsGridpointSnow("MPX", 107, 71, "America/Chicago", nowMs);
    expect(summary.totalSnow96hIn).toBeNull();
    expect(summary.totalIce96hIn).toBeNull();
    expect(summary.totalQpf96hIn).toBeNull();
    expect(summary.impliedSlr).toBeNull();
    expect(summary.peakWindowSnowIn).toBeNull();
    expect(summary.bins[0]?.snowIn).toBeNull();
  });
});
