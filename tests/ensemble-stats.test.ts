import { afterEach, describe, expect, it, vi } from "vitest";
import type { EnsembleMemberSeries } from "@/lib/types/weather";
import {
  fetchOpenMeteoEnsembles,
  parseOpenMeteoEnsemblePayload,
} from "@/providers/open-meteo/ensemble";
import {
  buildPercentileBand,
  computeHourlyEnsemble,
  computePercentile,
  computeSnowExceedance,
  summarizeEnsembleWindow,
} from "@/services/domain/ensemble-stats";

describe("ensemble statistics", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("computes linear-interpolated percentiles and returns null for empty input", () => {
    expect(computePercentile([], 50)).toBeNull();
    expect(computePercentile([4.2], 90)).toBe(4.2);
    expect(computePercentile([0, 10, 20, 30, 40], 50)).toBe(20);
    expect(computePercentile([0, 10, 20, 30, 40], 10)).toBe(4);
    expect(computePercentile([0, 10, 20, 30, 40], 90)).toBe(36);
  });

  it("separates agreement % from conditional wet-member intensity and computes snow exceedance odds", () => {
    // 10 members: 7 are dry (0 mm), 3 are heavy (~25.4 mm = 1.00 in, 15.24 cm = 6.0 in snow)
    const members: EnsembleMemberSeries[] = Array.from({ length: 10 }, (_, i) => ({
      memberId: `gefs_m${i}`,
      model: "gfs_seamless",
      precipMm: i < 7 ? [0, 0, 0] : [10, 10, 5.4],
      snowfallCm: i < 7 ? [0, 0, 0] : [5, 5, 5.24],
    }));

    const summary = summarizeEnsembleWindow(members, 24);
    expect(summary.validMembers).toBe(10);
    expect(summary.wetMembers).toBe(3);
    expect(summary.agreementPct).toBe(30);
    // Unconditional median is 0.00 in because 70% are dry
    expect(summary.qpfIn.p50).toBe(0);
    // Conditional median among wet members is 1.00 in!
    expect(summary.conditionalQpfIn.p50).toBe(1);
    expect(summary.conditionalSnowIn.p50).toBe(6);
    expect(summary.snowExceedance).toEqual({
      ge1Pct: 30,
      ge2Pct: 30,
      ge4Pct: 30,
      ge6Pct: 30,
      ge8Pct: 0,
      ge12Pct: 0,
    });

    expect(computeSnowExceedance([null, null])).toBeNull();
    expect(computeSnowExceedance([0.5, 1.5, 4.2, 8.5, 13.0])).toEqual({
      ge1Pct: 80,
      ge2Pct: 60,
      ge4Pct: 60,
      ge6Pct: 40,
      ge8Pct: 40,
      ge12Pct: 20,
    });

    // 96h window captures snow arriving on Day 3 (hours 60-74)
    const stormMembers: EnsembleMemberSeries[] = [
      {
        memberId: "m1",
        model: "ecmwf_ifs025",
        precipMm: Array.from({ length: 96 }, (_, h) => (h >= 60 && h < 70 ? 2.54 : 0)),
        snowfallCm: Array.from({ length: 96 }, (_, h) => (h >= 60 && h < 70 ? 2.54 : 0)),
      },
    ];
    expect(summarizeEnsembleWindow(stormMembers, 48).snowIn.p50).toBe(0);
    const w96 = summarizeEnsembleWindow(stormMembers, 96);
    expect(w96.hours).toBe(96);
    expect(w96.snowIn.p50).toBe(10);
    expect(w96.snowExceedance?.ge8Pct).toBe(100);
  });

  it("does not coerce null members into 0 or carry frozen cumulative totals past early-ending member horizons", () => {
    const band = buildPercentileBand([null, null]);
    expect(band.p50).toBeNull();
    expect(band.validMembers).toBe(0);

    const hourly = computeHourlyEnsemble(
      ["2026-11-20T00:00", "2026-11-20T01:00"],
      [
        {
          memberId: "m1",
          model: "gfs_seamless",
          precipMm: [null, null],
          snowfallCm: [null, null],
        },
      ]
    );
    expect(hourly[0]?.agreementPct).toBeNull();
    expect(hourly[0]?.cumulativePrecipIn.p50).toBeNull();

    // Early-ending member (only hour 0 valid) must not stay in validMembers at hour 2
    const mixedHorizon = computeHourlyEnsemble(
      ["2026-11-20T00:00", "2026-11-20T01:00", "2026-11-20T02:00"],
      [
        {
          memberId: "short",
          model: "icon_seamless",
          precipMm: [0, null, null],
          snowfallCm: [0, null, null],
        },
        {
          memberId: "long",
          model: "gfs_seamless",
          precipMm: [12.7, 12.7, 12.7],
          snowfallCm: [0, 0, 0],
        },
      ]
    );
    expect(mixedHorizon[0]?.cumulativePrecipIn.validMembers).toBe(2);
    expect(mixedHorizon[2]?.cumulativePrecipIn.validMembers).toBe(1);
    expect(mixedHorizon[2]?.cumulativePrecipIn.p50).toBe(1.5);
  });

  it("parses Open-Meteo ensemble fixture and aligns shifted timestamps across models", async () => {
    const fixture = {
      timezone: "America/Chicago",
      hourly: {
        time: ["2026-11-20T00:00", "2026-11-20T01:00"],
        precipitation: [0, 2.54],
        snowfall: [0, 2.54],
        precipitation_member01: [0, 5.08],
        snowfall_member01: [0, 5.08],
        precipitation_member02: [null, 0],
        snowfall_member02: [null, 0],
      },
    };

    const parsed = parseOpenMeteoEnsemblePayload("ecmwf_ifs025", fixture);
    expect(parsed.members).toHaveLength(3);
    expect(parsed.members[2]?.precipMm[0]).toBeNull();
    expect(parsed.members[2]?.precipMm[1]).toBe(0);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("gfs_seamless")) {
        return Response.json({
          timezone: "America/Chicago",
          hourly: {
            time: ["2026-11-20T00:00", "2026-11-20T01:00", "2026-11-20T02:00"],
            precipitation: [0, 2.54, 0],
            snowfall: [0, 0, 0],
          },
        });
      }
      // Shifted start time by 1 hour
      return Response.json({
        timezone: "America/Chicago",
        hourly: {
          time: ["2026-11-20T01:00", "2026-11-20T02:00"],
          precipitation: [5.08, 0],
          snowfall: [0, 0],
        },
      });
    });

    const fetched = await fetchOpenMeteoEnsembles(44.9778, -93.265, "America/Chicago", 1);
    const ecmwf = fetched.members.find((m) => m.model === "ecmwf_ifs025");
    expect(fetched.times).toEqual(["2026-11-20T00:00", "2026-11-20T01:00", "2026-11-20T02:00"]);
    expect(ecmwf?.precipMm).toEqual([null, 5.08, 0]);
  });
});
