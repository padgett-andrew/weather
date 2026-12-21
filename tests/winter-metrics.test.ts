import { describe, expect, it } from "vitest";
import {
  analyzeWinterReality,
  classifyPType,
  estimateSlrFrom850Temp,
  shouldShowThermalProfile,
} from "@/services/domain/winter-metrics";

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
    expect(summary.refreezeReason).toContain("black-ice risk");
    expect(summary.minTemp850C).toBe(-10);
    expect(summary.minFreezingLevelFt).toBe(0);
    expect(shouldShowThermalProfile(summary)).toBe(true);
  });

  it("hides thermal profile on dry days and shows it when winter precipitation or cold rain is present", () => {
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

    const dryColdWinter = analyzeWinterReality({
      times: ["2026-01-20T12:00", "2026-01-20T13:00"],
      temp2mC: [-12, -10],
      temp850C: [-15, -14],
      freezingLevelM: [0, 0],
      precipMm: [0, 0],
      snowfallCm: [0, 0],
    });
    expect(shouldShowThermalProfile(dryColdWinter)).toBe(false);

    const dryChillySpring = analyzeWinterReality({
      times: ["2026-04-05T12:00", "2026-04-05T13:00"],
      temp2mC: [8, 9],
      temp850C: [1.5, 2.5],
      freezingLevelM: [2500, 2600],
      precipMm: [0, 0],
      snowfallCm: [0, 0],
    });
    expect(shouldShowThermalProfile(dryChillySpring)).toBe(false);

    // Warm rain followed 36h later by dry cold air (>12h gap, no refreeze, no cold precip)
    const hours40 = Array.from({ length: 40 }, (_, i) => {
      const day = 10 + Math.floor(i / 24);
      const hh = String(i % 24).padStart(2, "0");
      return `2026-11-${day}T${hh}:00`;
    });
    const warmRainThenLaterDryCold = analyzeWinterReality({
      times: hours40,
      temp2mC: hours40.map((_, i) => (i < 36 ? 13 : -4)),
      temp850C: hours40.map((_, i) => (i < 36 ? 8 : -6)),
      freezingLevelM: hours40.map((_, i) => (i < 36 ? 3200 : 200)),
      precipMm: hours40.map((_, i) => (i < 3 ? 4.0 : 0)),
      snowfallCm: hours40.map(() => 0),
    });
    expect(shouldShowThermalProfile(warmRainThenLaterDryCold)).toBe(false);

    const wetChillySpring = analyzeWinterReality({
      times: ["2026-04-05T12:00", "2026-04-05T13:00"],
      temp2mC: [3, 4],
      temp850C: [1.5, 2.0],
      freezingLevelM: [1200, 1300],
      precipMm: [2.0, 1.5],
      snowfallCm: [0, 0],
    });
    expect(shouldShowThermalProfile(wetChillySpring)).toBe(true);

    const freezingRainOnly = analyzeWinterReality({
      times: ["2026-12-01T12:00", "2026-12-01T13:00"],
      temp2mC: [-1, -1],
      temp850C: [2.0, 2.0],
      freezingLevelM: [900, 900],
      precipMm: [3.0, 2.0],
      snowfallCm: [0, 0],
    });
    expect(shouldShowThermalProfile(freezingRainOnly)).toBe(true);
  });

  it("keeps estimatedSlr null on all-rain and freezing-rain days without leaking a 7:1 ratio", () => {
    // 42°F (5.5°C) all-rain with 850 hPa +1.2°C and zero snow
    const chillyAllRain = analyzeWinterReality({
      times: ["2026-11-12T12:00", "2026-11-12T13:00"],
      temp2mC: [5.5, 5.5],
      temp850C: [1.2, 1.2],
      freezingLevelM: [1200, 1200],
      precipMm: [4.0, 4.0],
      snowfallCm: [0, 0],
    });
    expect(chillyAllRain.dominantPType).toBe("all-rain");
    expect(chillyAllRain.estimatedSlr).toBeNull();
    expect(chillyAllRain.slrSource).toBe("none");

    // 29°F (-1.7°C) freezing rain with 850 hPa +1.0°C and zero snow
    const freezingRain = analyzeWinterReality({
      times: ["2026-12-05T12:00", "2026-12-05T13:00"],
      temp2mC: [-1.7, -1.7],
      temp850C: [1.0, 1.0],
      freezingLevelM: [900, 900],
      precipMm: [4.0, 4.0],
      snowfallCm: [0, 0],
    });
    expect(freezingRain.dominantPType).toBe("freezing-rain-risk");
    expect(freezingRain.estimatedSlr).toBeNull();
    expect(freezingRain.slrSource).toBe("none");
    expect(shouldShowThermalProfile(freezingRain)).toBe(true);

    // Cold snow event without explicit model snowfall still uses thermal-estimate SLR
    const lightSnowThermal = analyzeWinterReality({
      times: ["2026-01-15T12:00", "2026-01-15T13:00"],
      temp2mC: [-6.0, -6.0],
      temp850C: [-10.0, -10.0],
      freezingLevelM: [0, 0],
      precipMm: [1.5, 1.5],
      snowfallCm: [0, 0],
    });
    expect(lightSnowThermal.dominantPType).toBe("all-snow");
    expect(lightSnowThermal.estimatedSlr).toBe(15);
    expect(lightSnowThermal.slrSource).toBe("thermal-estimate");
  });

  it("keeps 52°F warm rain with +0.5°C 850 hPa as all-rain and computes rain-to-snow SLR strictly on snow hours", () => {
    expect(classifyPType(52, 0.5, 0.2, 0)).toBe("all-rain");

    const warmRainCoolAloft = analyzeWinterReality({
      times: ["2026-04-20T12:00", "2026-04-20T13:00"],
      temp2mC: [11.1, 11.5], // ~52°F
      temp850C: [0.5, 0.4],
      freezingLevelM: [1500, 1500],
      precipMm: [4.0, 3.0],
      snowfallCm: [0, 0],
    });
    expect(warmRainCoolAloft.dominantPType).toBe("all-rain");
    expect(warmRainCoolAloft.rainSnowLineRisk).toBe(false);
    expect(warmRainCoolAloft.estimatedSlr).toBeNull();
    expect(shouldShowThermalProfile(warmRainCoolAloft)).toBe(false);

    // 4h heavy warm rain (40mm, 0 snow) followed by 4h 12:1 snow (10.16mm = 0.40" liquid, 12.192cm = 4.8" snow)
    const transition = analyzeWinterReality({
      times: Array.from({ length: 8 }, (_, i) => `2026-11-20T0${i}:00`),
      temp2mC: [7, 7, 6, 5, -3, -4, -5, -6],
      temp850C: [4, 4, 3, 3, -6, -7, -8, -8],
      freezingLevelM: [1800, 1800, 1600, 1500, 0, 0, 0, 0],
      precipMm: [10, 10, 10, 10, 2.54, 2.54, 2.54, 2.54],
      snowfallCm: [0, 0, 0, 0, 3.048, 3.048, 3.048, 3.048],
    });
    expect(transition.slrSource).toBe("model-ratio");
    expect(transition.estimatedSlr).toBe(12);
    expect(transition.totalSnowIn).toBe(4.8);
    expect(transition.peakSnowRateInPerHr).toBe(1.2);
  });

  it("analyzes a 96h window by default so Day-3 winter storms populate totals and peak snow rates", () => {
    const times = Array.from({ length: 84 }, (_, i) => {
      const day = 20 + Math.floor(i / 24);
      const hh = String(i % 24).padStart(2, "0");
      return `2026-12-${day}T${hh}:00`;
    });
    const summary = analyzeWinterReality({
      times,
      temp2mC: times.map((_, i) => (i >= 54 ? -4 : 0)),
      temp850C: times.map((_, i) => (i >= 54 ? -11 : -2)),
      freezingLevelM: times.map((_, i) => (i >= 54 ? 0 : 400)),
      precipMm: times.map((_, i) => (i >= 58 && i <= 63 ? 2.54 : 0)),
      snowfallCm: times.map((_, i) => (i === 60 ? 3.81 : i >= 58 && i <= 63 ? 2.54 : 0)),
    });

    expect(summary.windowHours).toBe(84);
    expect(summary.dominantPType).toBe("all-snow");
    expect(summary.totalSnowIn).toBe(6.5);
    expect(summary.totalPrecipIn).toBe(0.6);
    expect(summary.peakSnowRateInPerHr).toBe(1.5);
    expect(summary.peakSnowTime).toBe(times[60]);
    expect(shouldShowThermalProfile(summary)).toBe(true);

    const allNull = analyzeWinterReality({
      times: ["2026-12-20T00:00", "2026-12-20T01:00"],
      temp2mC: [null, null],
      temp850C: [null, null],
      freezingLevelM: [null, null],
      precipMm: [null, null],
      snowfallCm: [null, null],
    });
    expect(allNull.totalSnowIn).toBeNull();
    expect(allNull.totalPrecipIn).toBeNull();
    expect(allNull.peakSnowRateInPerHr).toBeNull();
    expect(allNull.peakSnowTime).toBeNull();
  });

  it("falls back to 850 hPa thermal SLR when global models emit synthetic flat 7:1 snow in cold air aloft", () => {
    // Open-Meteo GFS flat 0.7 cm/mm (7:1) despite dendritic -12C aloft
    const coldFlatSeven = analyzeWinterReality({
      times: ["2026-12-23T12:00", "2026-12-23T13:00", "2026-12-23T14:00"],
      temp2mC: [-6, -7, -8],
      temp850C: [-12, -13, -12],
      freezingLevelM: [0, 0, 0],
      precipMm: [4.0, 4.0, 4.0],
      snowfallCm: [2.8, 2.8, 2.8],
    });
    expect(coldFlatSeven.slrSource).toBe("thermal-estimate");
    expect(coldFlatSeven.estimatedSlr).toBeGreaterThanOrEqual(15);

    // Genuine heavy wet 7:1 snow when aloft is near -1C stays model-ratio
    const warmWetSeven = analyzeWinterReality({
      times: ["2026-12-23T12:00", "2026-12-23T13:00"],
      temp2mC: [0, 0],
      temp850C: [-1.0, -1.0],
      freezingLevelM: [300, 300],
      precipMm: [5.0, 5.0],
      snowfallCm: [3.5, 3.5],
    });
    expect(warmWetSeven.slrSource).toBe("model-ratio");
    expect(warmWetSeven.estimatedSlr).toBe(7);
  });
});
