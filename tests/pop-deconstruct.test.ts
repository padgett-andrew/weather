import { describe, expect, it } from "vitest";
import type { LocationConfig } from "@/lib/config/locations";
import type { WindowAgreementSummary } from "@/lib/types/weather";
import { buildMeteorologicalSnapshot } from "@/services/domain/ai-context";
import { buildPercentileBand } from "@/services/domain/ensemble-stats";
import { classifyPressureTrend, deconstructPop } from "@/services/domain/pop-deconstruct";

function makeWindow(
  agreementPct: number | null,
  condMedianIn: number,
  condP90In: number
): WindowAgreementSummary {
  const wet = agreementPct ?? 0;
  return {
    hours: 24,
    totalMembers: 100,
    validMembers: agreementPct === null ? 0 : 100,
    wetMembers: wet,
    agreementPct,
    qpfIn: buildPercentileBand(agreementPct === null ? [] : [0, 0, condMedianIn]),
    conditionalQpfIn: {
      p10: condMedianIn * 0.5,
      p50: condMedianIn,
      p90: condP90In,
      min: condMedianIn * 0.4,
      max: condP90In * 1.1,
      validMembers: wet,
    },
    snowIn: buildPercentileBand([0]),
    conditionalSnowIn: buildPercentileBand([]),
  };
}

describe("PoP deconstruction", () => {
  it("identifies a boom-or-bust storm track miss when agreement is low but wet members are heavy", () => {
    const result = deconstructPop({
      window24h: makeWindow(30, 0.55, 0.95),
      rainMm: [2, 4, 3],
      showersMm: [0, 0.2, 0],
      capeJKg: [0, 10, 0],
      pressureMslHpa: [1015, 1014, 1012, 1011, 1010, 1009, 1008],
    });

    expect(result.storyType).toBe("boom-or-bust-miss");
    expect(result.detail).toContain("miss the area");
    expect(result.detail).toContain('0.55"–0.95"');
    expect(result.detail).not.toContain("MSP");
    expect(result.regime).toBe("stratiform-synoptic");
    expect(result.pressureTrend).toBe("falling-rapidly");
    expect(result.pressureDelta6hHpa).toBe(-7);
  });

  it("identifies organized convective regime when CAPE is high and showers dominate", () => {
    const result = deconstructPop({
      window24h: makeWindow(65, 0.6, 1.4),
      rainMm: [0, 0.5, 0],
      showersMm: [0, 8.0, 4.0],
      capeJKg: [400, 1650, 1200],
      pressureMslHpa: [1012, 1011.5, 1011, 1010.5, 1010, 1009.5, 1009],
    });

    expect(result.storyType).toBe("widespread-significant");
    expect(result.regime).toBe("organized-convective");
    expect(result.peakCapeJKg).toBe(1650);
    expect(result.convectiveSharePct).toBeGreaterThan(90);
  });

  it("classifies steady and unknown pressure trends safely (including single-point series)", () => {
    expect(classifyPressureTrend([null, null]).label).toBe("unknown");
    expect(classifyPressureTrend([1012, null, null, null, null, null, null])).toEqual({
      label: "unknown",
      delta6hHpa: null,
    });
    expect(
      classifyPressureTrend([1018, 1018.2, 1018.1, 1018.3, 1018.2, 1018.4, 1018.5]).label
    ).toBe("steady");
  });

  it("keeps regime='dry' across 0–14% (including capped-CAPE dry days), switches at 15%, and preserves null vs 0", () => {
    for (const agreement of [0, 10, 12, 14]) {
      const res = deconstructPop({
        window24h: makeWindow(agreement, 0, 0),
        rainMm: [0, 0],
        showersMm: [0, 0],
        capeJKg: agreement === 12 ? [1200, 1400] : [0, 0],
        pressureMslHpa: [1018, 1018, 1018, 1018, 1018, 1018, 1018],
      });
      expect([res.storyType, res.headline, res.detail, res.regime]).toEqual([
        "dry-high-confidence",
        "Dry next 24 hours",
        "",
        "dry",
      ]);
    }

    const denver: LocationConfig = {
      id: "denver-co",
      name: "Denver",
      state: "CO",
      lat: 39.7392,
      lon: -104.9903,
      timezone: "America/Denver",
      nwsOffice: "BOU",
      nwsGridX: 62,
      nwsGridY: 60,
      nexradSite: "KFTG",
      stations: [{ id: "KDEN", name: "Denver Intl", lat: 39.86, lon: -104.67, role: "primary" }],
    };
    const w12 = makeWindow(12, 0, 0);
    const iso = "2026-12-17T12:00:00Z";
    const snap = buildMeteorologicalSnapshot({
      location: denver,
      observations: null,
      ensemble: {
        lat: denver.lat,
        lon: denver.lon,
        timezone: denver.timezone,
        totalMembers: 100,
        modelCounts: { gfs_seamless: 30, ecmwf_ifs025: 50, icon_seamless: 20 },
        windows: { h24: w12, h48: w12, h72: w12 },
        hourly: [],
        degradedSources: [],
        fetchedAt: iso,
      },
      models: {
        lat: denver.lat,
        lon: denver.lon,
        timezone: denver.timezone,
        times: [],
        models: [],
        winter: null,
        degradedSources: [],
        fetchedAt: iso,
        primarySeries: {
          sourceModel: "NBM",
          times: ["2026-12-17T12:00", "2026-12-17T13:00"],
          temp2mC: [28, 30],
          temp850C: [18, 19],
          freezingLevelM: [4500, 4600],
          precipMm: [0, 0],
          rainMm: [0, 0],
          showersMm: [0, 0],
          snowfallCm: [0, 0],
          capeJKg: [1200, 1400],
          pressureMslHpa: [1015, 1015],
          windGustsMph: [10, 12],
        },
      },
      afd: null,
      convective: null,
      degradedSources: [],
    });
    expect(snap).toContain("Dry next 24 hours | Regime: dry");
    expect(snap).not.toContain("Dry next 24 hours | Regime: stratiform-synoptic");
    expect(snap).not.toContain("Dry next 24 hours | Regime: organized-convective");

    const at15 = deconstructPop({
      window24h: makeWindow(15, 0.08, 0.12),
      rainMm: [1, 1],
      showersMm: [0, 0],
      capeJKg: [0, 0],
      pressureMslHpa: [1016, 1016, 1016, 1016, 1016, 1016, 1016],
    });
    expect([at15.storyType, at15.regime]).toEqual(["light-scattered-cells", "stratiform-synoptic"]);

    const unknown = deconstructPop({
      window24h: makeWindow(null, 0, 0),
      rainMm: [],
      showersMm: [],
      capeJKg: [],
      pressureMslHpa: [],
    });
    expect([unknown.storyType, unknown.headline]).toEqual(["uncertain", "Outlook unavailable"]);
  });

  it("folds precipitation regime into plain-English headlines without 'precip' jargon", () => {
    const steadyRain = deconstructPop({
      window24h: makeWindow(80, 0.55, 0.85),
      rainMm: [4, 5, 3],
      showersMm: [0, 0, 0],
      capeJKg: [0, 0, 0],
      pressureMslHpa: [1014, 1013, 1012, 1011, 1010, 1009, 1008],
      snowLikely: false,
    });
    expect(steadyRain.headline).toBe("Steady rain likely");

    const steadySnow = deconstructPop({
      window24h: makeWindow(80, 0.55, 0.85),
      rainMm: [4, 5, 3],
      showersMm: [0, 0, 0],
      capeJKg: [0, 0, 0],
      pressureMslHpa: [1014, 1013, 1012, 1011, 1010, 1009, 1008],
      snowLikely: true,
    });
    expect(steadySnow.headline).toBe("Steady snow likely");

    const popupShowers = deconstructPop({
      window24h: makeWindow(30, 0.1, 0.2),
      rainMm: [0, 0.2, 0],
      showersMm: [0, 3.0, 2.0],
      capeJKg: [350, 450, 300],
      pressureMslHpa: [1014, 1014, 1014, 1014, 1014, 1014, 1014],
    });
    expect(popupShowers.headline).toBe("Pop-up showers possible");

    const passingShowers = deconstructPop({
      window24h: makeWindow(35, 0.08, 0.15),
      rainMm: [2.0, 2.0, 1.0],
      showersMm: [1.5, 1.5, 0.5],
      capeJKg: [50, 80, 40],
      pressureMslHpa: [1014, 1013.5, 1013, 1013, 1013, 1013, 1013],
    });
    expect(passingShowers.headline).toBe("Passing showers possible");

    const stormsLikely = deconstructPop({
      window24h: makeWindow(70, 0.65, 1.2),
      rainMm: [0, 0.5, 0],
      showersMm: [2.0, 8.0, 4.0],
      capeJKg: [800, 1500, 1100],
      pressureMslHpa: [1012, 1011, 1010, 1009, 1008, 1007, 1006],
    });
    expect(stormsLikely.headline).toBe("Storms likely");

    for (const r of [steadyRain, steadySnow, popupShowers, passingShowers, stormsLikely]) {
      expect(r.headline.toLowerCase()).not.toContain("precip");
    }
  });

  it("produces freezing-rain headlines and consistent mixed-frontal snow wording", () => {
    const freezingRainLikely = deconstructPop({
      window24h: makeWindow(80, 0.5, 0.8),
      rainMm: [4, 4, 3],
      showersMm: [0, 0, 0],
      capeJKg: [0, 0, 0],
      pressureMslHpa: [1014, 1013, 1012, 1011, 1010, 1009, 1008],
      freezingRainLikely: true,
    });
    expect(freezingRainLikely.storyType).toBe("widespread-significant");
    expect(freezingRainLikely.headline).toBe("Freezing rain likely");

    const lightFreezingRainPossible = deconstructPop({
      window24h: makeWindow(30, 0.08, 0.15),
      rainMm: [2, 2, 1],
      showersMm: [0, 0, 0],
      capeJKg: [0, 0, 0],
      pressureMslHpa: [1014, 1014, 1014, 1014, 1014, 1014, 1014],
      freezingRainLikely: true,
    });
    expect(lightFreezingRainPossible.storyType).toBe("light-scattered-cells");
    expect(lightFreezingRainPossible.headline).toBe("Light freezing rain possible");

    const lightFreezingRainLikely = deconstructPop({
      window24h: makeWindow(75, 0.15, 0.25),
      rainMm: [2, 2, 1],
      showersMm: [0, 0, 0],
      capeJKg: [0, 0, 0],
      pressureMslHpa: [1014, 1014, 1014, 1014, 1014, 1014, 1014],
      freezingRainLikely: true,
    });
    expect(lightFreezingRainLikely.storyType).toBe("widespread-light");
    expect(lightFreezingRainLikely.headline).toBe("Light freezing rain likely");

    const boomOrBustFreezing = deconstructPop({
      window24h: makeWindow(30, 0.45, 0.8),
      rainMm: [3, 3, 2],
      showersMm: [0, 0, 0],
      capeJKg: [0, 0, 0],
      pressureMslHpa: [1014, 1013, 1012, 1011, 1010, 1009, 1008],
      freezingRainLikely: true,
    });
    expect(boomOrBustFreezing.storyType).toBe("boom-or-bust-miss");
    expect(boomOrBustFreezing.headline).toBe("Boom-or-bust storm track");

    const passingSnowShowers = deconstructPop({
      window24h: makeWindow(35, 0.08, 0.15),
      rainMm: [2.0, 2.0, 1.0],
      showersMm: [1.5, 1.5, 0.5],
      capeJKg: [50, 80, 40],
      pressureMslHpa: [1014, 1013.5, 1013, 1013, 1013, 1013, 1013],
      snowLikely: true,
    });
    expect(passingSnowShowers.storyType).toBe("light-scattered-cells");
    expect(passingSnowShowers.regime).toBe("mixed-frontal");
    expect(passingSnowShowers.headline).toBe("Passing snow showers possible");

    for (const r of [
      freezingRainLikely,
      lightFreezingRainPossible,
      lightFreezingRainLikely,
      boomOrBustFreezing,
      passingSnowShowers,
    ]) {
      expect(r.headline.toLowerCase()).not.toContain("precip");
    }
  });

  it("reports snowfall volume instead of liquid QPF in detail copy when snow is expected", () => {
    const snowyWindow: WindowAgreementSummary = {
      ...makeWindow(75, 0.45, 0.72),
      snowIn: { p10: 1.5, p50: 3.5, p90: 5.8, min: 0.5, max: 7.0, validMembers: 100 },
      conditionalSnowIn: { p10: 2.0, p50: 4.0, p90: 6.2, min: 1.0, max: 7.0, validMembers: 75 },
    };

    const steadySnow = deconstructPop({
      window24h: snowyWindow,
      rainMm: [0, 0, 0],
      showersMm: [0, 0, 0],
      capeJKg: [0, 0, 0],
      pressureMslHpa: [1014, 1013, 1012, 1011, 1010, 1009, 1008],
      snowLikely: true,
    });
    expect(steadySnow.headline).toBe("Steady snow likely");
    expect(steadySnow.detail).toContain('4.0"–6.2" snow');
    expect(steadySnow.detail).not.toContain('0.45"');

    const boomOrBustSnow = deconstructPop({
      window24h: { ...snowyWindow, agreementPct: 35, wetMembers: 35 },
      rainMm: [0, 0, 0],
      showersMm: [0, 0, 0],
      capeJKg: [0, 0, 0],
      pressureMslHpa: [1014, 1012, 1010, 1008, 1006, 1004, 1002],
      snowLikely: true,
    });
    expect(boomOrBustSnow.storyType).toBe("boom-or-bust-miss");
    expect(boomOrBustSnow.detail).toContain('4.0"–6.2" snow');

    const freezingOverride = deconstructPop({
      window24h: snowyWindow,
      rainMm: [3, 3, 2],
      showersMm: [0, 0, 0],
      capeJKg: [0, 0, 0],
      pressureMslHpa: [1014, 1013, 1012, 1011, 1010, 1009, 1008],
      freezingRainLikely: true,
    });
    expect(freezingOverride.headline).toBe("Freezing rain likely");
    expect(freezingOverride.detail).toContain('0.45"–0.72"');
    expect(freezingOverride.detail).not.toContain("snow");

    const lightSnowWindow: WindowAgreementSummary = {
      ...makeWindow(70, 0.12, 0.2),
      snowIn: { p10: 0.4, p50: 0.8, p90: 1.5, min: 0.1, max: 2.0, validMembers: 100 },
      conditionalSnowIn: { p10: 0.5, p50: 0.8, p90: 1.5, min: 0.2, max: 2.0, validMembers: 70 },
    };
    const lightWidespread = deconstructPop({
      window24h: lightSnowWindow,
      rainMm: [0, 0],
      showersMm: [0, 0],
      capeJKg: [0, 0],
      pressureMslHpa: [1014, 1014, 1014, 1014, 1014, 1014, 1014],
      snowLikely: true,
    });
    expect(lightWidespread.detail).toBe('Most models agree on light snow (0.8"–1.5").');
    expect(lightWidespread.detail.match(/snow/gi)).toHaveLength(1);

    const lightMinority = deconstructPop({
      window24h: { ...lightSnowWindow, agreementPct: 30, wetMembers: 30 },
      rainMm: [0, 0],
      showersMm: [0, 0],
      capeJKg: [0, 0],
      pressureMslHpa: [1014, 1014, 1014, 1014, 1014, 1014, 1014],
      snowLikely: true,
    });
    expect(lightMinority.detail).toBe(
      'Only a minority of models bring snow, with 0.8"–1.5" possible.'
    );
    expect(lightMinority.detail.match(/snow/gi)).toHaveLength(1);
  });
});
