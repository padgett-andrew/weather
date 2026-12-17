import { describe, expect, it } from "vitest";
import { buildPercentileBand, type WindowAgreementSummary } from "@/services/ensemble-stats";
import { classifyPressureTrend, deconstructPop } from "@/services/pop-deconstruct";

function makeWindow(
  agreementPct: number,
  condMedianIn: number,
  condP90In: number
): WindowAgreementSummary {
  return {
    hours: 24,
    totalMembers: 100,
    validMembers: 100,
    wetMembers: agreementPct,
    agreementPct,
    qpfIn: buildPercentileBand([0, 0, condMedianIn]),
    conditionalQpfIn: {
      p10: condMedianIn * 0.5,
      p50: condMedianIn,
      p90: condP90In,
      min: condMedianIn * 0.4,
      max: condP90In * 1.1,
      validMembers: agreementPct,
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

  it("classifies steady and unknown pressure trends safely", () => {
    expect(classifyPressureTrend([null, null]).label).toBe("unknown");
    expect(
      classifyPressureTrend([1018, 1018.2, 1018.1, 1018.3, 1018.2, 1018.4, 1018.5])
        .label
    ).toBe("steady");
  });

  it("suppresses redundant detail copy on dry high-confidence days", () => {
    for (const agreement of [0, 10]) {
      const res = deconstructPop({
        window24h: makeWindow(agreement, 0, 0),
        rainMm: [0, 0, 0],
        showersMm: [0, 0, 0],
        capeJKg: [0, 0, 0],
        pressureMslHpa: [1020, 1020, 1020, 1020, 1020, 1020, 1020],
      });
      expect(res.storyType).toBe("dry-high-confidence");
      expect(res.headline).toBe("Dry next 24 hours");
      expect(res.detail).toBe("");
    }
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
});
