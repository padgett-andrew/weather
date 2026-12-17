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
});
