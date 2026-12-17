import { describe, expect, it } from "vitest";
import {
  analyzeWinterReality,
  classifyPType,
  estimateSlrFrom850Temp,
  shouldShowThermalProfile,
} from "@/services/winter-metrics";

describe("winter thermal profile & SLR analysis", () => {
  it("estimates fluffy dendritic SLR for cold Alberta clipper 850 hPa temps", () => {
    expect(estimateSlrFrom850Temp(-14)).toBe(18);
    expect(estimateSlrFrom850Temp(-6)).toBe(12);
    expect(estimateSlrFrom850Temp(0)).toBe(7);
    expect(estimateSlrFrom850Temp(4)).toBeNull();
    expect(estimateSlrFrom850Temp(null)).toBeNull();
  });

  it("detects freezing rain risk when 850 hPa warm nose sits above sub-freezing surface", () => {
    expect(classifyPType(29, 2.0, 0.15, 0)).toBe("freezing-rain-risk");
    expect(classifyPType(22, -10, 0.1, 1.5)).toBe("all-snow");
    expect(classifyPType(34, -1, 0.1, 0.3)).toBe("mixed-rain-snow");
    expect(classifyPType(28, -8, 0, 0)).toBe("dry");
  });

  it("computes model SLR and flags high refreeze risk when temps plunge after rain", () => {
    const times = Array.from({ length: 10 }, (_, i) => `2026-11-20T0${i}:00`);
    const summary = analyzeWinterReality({
      times,
      // Starts 38°F (3.3°C) with rain, then plunges to 23°F (-5°C)
      temp2mC: [3.5, 3.0, 1.0, -0.5, -2.0, -4.0, -5.0, -5.5, -6.0, -6.0],
      temp850C: [2.0, 1.0, -1.0, -4.0, -7.0, -9.0, -10.0, -10.0, -10.0, -10.0],
      freezingLevelM: [1200, 900, 500, 100, 0, 0, 0, 0, 0, 0],
      precipMm: [5.0, 4.0, 2.0, 1.0, 0, 0, 0, 0, 0, 0],
      snowfallCm: [0, 0, 1.0, 1.5, 0, 0, 0, 0, 0, 0],
    });

    expect(summary.rainSnowLineRisk).toBe(true);
    expect(summary.refreezeRisk).toBe("high");
    expect(summary.refreezeReason).toContain("black-ice / refreeze");
    expect(summary.minTemp850C).toBe(-10);
    expect(summary.minFreezingLevelFt).toBe(0);
    expect(shouldShowThermalProfile(summary)).toBe(true);
  });

  it("hides thermal profile on warm dry days and shows it when near-freezing", () => {
    expect(shouldShowThermalProfile(null)).toBe(false);

    const warmSummer = analyzeWinterReality({
      times: ["2026-07-15T12:00", "2026-07-15T13:00"],
      temp2mC: [29, 30],
      temp850C: [16, 17],
      freezingLevelM: [4200, 4300],
      precipMm: [0, 0],
      snowfallCm: [0, 0],
    });
    expect(shouldShowThermalProfile(warmSummer)).toBe(false);

    const chillySpring = analyzeWinterReality({
      times: ["2026-04-05T12:00", "2026-04-05T13:00"],
      temp2mC: [8, 9],
      temp850C: [1.5, 2.5],
      freezingLevelM: [2500, 2600],
      precipMm: [0, 0],
      snowfallCm: [0, 0],
    });
    expect(shouldShowThermalProfile(chillySpring)).toBe(true);
  });
});
