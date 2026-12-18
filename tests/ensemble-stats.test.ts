import { describe, expect, it } from "vitest";
import type { EnsembleMemberSeries } from "@/lib/types/weather";
import { parseOpenMeteoEnsemblePayload } from "@/providers/open-meteo/ensemble";
import {
  buildPercentileBand,
  computeHourlyEnsemble,
  computePercentile,
  summarizeEnsembleWindow,
} from "@/services/domain/ensemble-stats";

describe("ensemble statistics", () => {
  it("computes linear-interpolated percentiles and returns null for empty input", () => {
    expect(computePercentile([], 50)).toBeNull();
    expect(computePercentile([4.2], 90)).toBe(4.2);
    expect(computePercentile([0, 10, 20, 30, 40], 50)).toBe(20);
    expect(computePercentile([0, 10, 20, 30, 40], 10)).toBe(4);
    expect(computePercentile([0, 10, 20, 30, 40], 90)).toBe(36);
  });

  it("separates agreement % from conditional wet-member intensity", () => {
    // 10 members: 7 are dry (0 mm), 3 are heavy (~25.4 mm = 1.00 in)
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
  });

  it("does not coerce null members into 0 in percentile bands or hourly trajectories", () => {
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
  });

  it("parses Open-Meteo ensemble fixture with control and numbered members", () => {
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
  });
});
