import { describe, expect, it } from "vitest";
import type { HourlyForecastPoint } from "@/providers/open-meteo/forecast";
import type { ModelSummaryRow } from "@/providers/open-meteo/models";
import {
  buildWeatherNuanceSnapshot,
  computeModelConsensus,
  describeDewPointComfort,
  findPrecipWindows,
} from "@/services/nuance-synthesis";

function makeHour(
  hourIndex: number,
  overrides: Partial<HourlyForecastPoint> = {}
): HourlyForecastPoint {
  const hh = String(hourIndex % 24).padStart(2, "0");
  return {
    validTime: `2026-12-14T${hh}:00`,
    date: "2026-12-14",
    tempF: 48,
    feelsLikeF: 44,
    dewpointF: 36,
    humidityPct: 62,
    precipProbPct: 5,
    precipIn: 0,
    snowfallIn: 0,
    weatherCode: 2,
    cloudCoverPct: 40,
    windMph: 8,
    windGustMph: 14,
    windDirDeg: 270,
    isDay: hourIndex >= 7 && hourIndex <= 17,
    ...overrides,
  };
}

function makeModel(
  modelId: string,
  overrides: Partial<ModelSummaryRow> = {}
): ModelSummaryRow {
  return {
    modelId,
    label: modelId.toUpperCase(),
    status: "ok",
    qpf24hIn: 0.12,
    qpf48hIn: 0.25,
    snow24hIn: 0,
    snow48hIn: 0,
    minTemp24hF: 36,
    maxTemp24hF: 52,
    maxGust24hMph: 20,
    peakCape24hJKg: 100,
    hourlyTempF: [],
    hourlyPrecipIn: [],
    ...overrides,
  };
}

describe("describeDewPointComfort", () => {
  it("handles missing dew point without coercing to 0", () => {
    const res = describeDewPointComfort(null, 50);
    expect(res.dewpointF).toBeNull();
    expect(res.label).toBe("Awaiting obs");
  });

  it("classifies crisp vs muggy vs tropical dew points accurately", () => {
    expect(describeDewPointComfort(42, 60).label).toBe("Crisp & comfortable");
    expect(describeDewPointComfort(67, 84).label).toBe("Muggy");
    expect(describeDewPointComfort(74, 90).tone).toBe("rose");
  });
});

describe("findPrecipWindows", () => {
  it("identifies a dry 24h forecast cleanly", () => {
    const hours = Array.from({ length: 24 }, (_, i) =>
      makeHour(i, { precipProbPct: 10, precipIn: 0 })
    );
    const res = findPrecipWindows(hours);
    expect(res.hasWetWindow).toBe(false);
    expect(res.windowLabel).toBe("Dry 24h");
    expect(res.peakProbPct).toBe(10);
  });

  it("extracts contiguous afternoon precipitation window and expected QPF", () => {
    const hours = Array.from({ length: 24 }, (_, i) =>
      i >= 14 && i <= 17
        ? makeHour(i, { precipProbPct: i === 15 ? 55 : 35, precipIn: 0.06 })
        : makeHour(i, { precipProbPct: 5, precipIn: 0 })
    );
    const res = findPrecipWindows(hours);
    expect(res.hasWetWindow).toBe(true);
    expect(res.peakProbPct).toBe(55);
    expect(res.totalExpectedIn).toBe(0.24);
    expect(res.windowLabel).toContain("2p");
    expect(res.windowLabel).toContain("5p");
  });
});

describe("computeModelConsensus", () => {
  it("reports high agreement when models cluster tightly", () => {
    const res = computeModelConsensus([
      makeModel("nbm", { maxTemp24hF: 52, qpf24hIn: 0.1 }),
      makeModel("ecmwf", { maxTemp24hF: 53.5, qpf24hIn: 0.14 }),
      makeModel("gfs", { maxTemp24hF: 51.5, qpf24hIn: 0.08 }),
    ]);
    expect(res.label).toBe("High agreement");
    expect(res.tone).toBe("sage");
    expect(res.tempSpreadF).toBe(2);
  });

  it("flags divergent models when QPF or temperature spread is wide", () => {
    const res = computeModelConsensus([
      makeModel("nbm", { maxTemp24hF: 44, qpf24hIn: 0.05 }),
      makeModel("ecmwf", { maxTemp24hF: 54, qpf24hIn: 0.65 }),
    ]);
    expect(res.label).toBe("Divergent models");
    expect(res.tone).toBe("amber");
    expect(res.qpfSpreadIn).toBe(0.6);
  });
});

describe("buildWeatherNuanceSnapshot", () => {
  it("separates low ensemble PoP from heavy conditional wet-member intensity", () => {
    const snap = buildWeatherNuanceSnapshot({
      observations: null,
      forecast: {
        lat: 44.98,
        lon: -93.26,
        timezone: "America/Chicago",
        sourceModel: "NBM",
        daily: [
          {
            date: "2026-12-14",
            weatherCode: 61,
            tempMaxF: 44,
            tempMinF: 28,
            feelsLikeMaxF: 40,
            feelsLikeMinF: 22,
            precipSumIn: 0.1,
            snowfallSumIn: 0,
            precipProbMaxPct: 35,
            windMaxMph: 14,
            windGustMaxMph: 22,
            windDirDominantDeg: 220,
            cloudCoverMeanPct: 65,
            uvIndexMax: 2.1,
            sunrise: "2026-12-14T07:45",
            sunset: "2026-12-14T16:32",
          },
        ],
        hourly: Array.from({ length: 24 }, (_, i) =>
          makeHour(i, { precipProbPct: i === 16 ? 35 : 5, precipIn: i === 16 ? 0.1 : 0 })
        ),
        degradedSources: [],
        fetchedAt: "2026-12-14T12:00:00Z",
      },
      ensemble: {
        lat: 44.98,
        lon: -93.26,
        timezone: "America/Chicago",
        totalMembers: 100,
        modelCounts: { gfs_seamless: 30, ecmwf_ifs025: 50, icon_seamless: 20 },
        windows: {
          h24: {
            hours: 24,
            totalMembers: 100,
            validMembers: 100,
            wetMembers: 30,
            agreementPct: 30,
            qpfIn: { p10: 0, p50: 0, p90: 0.35, min: 0, max: 0.9, validMembers: 100 },
            conditionalQpfIn: { p10: 0.15, p50: 0.42, p90: 0.78, min: 0.05, max: 0.9, validMembers: 30 },
            snowIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
            conditionalSnowIn: { p10: null, p50: null, p90: null, min: null, max: null, validMembers: 0 },
          },
          h48: {
            hours: 48,
            totalMembers: 100,
            validMembers: 100,
            wetMembers: 35,
            agreementPct: 35,
            qpfIn: { p10: 0, p50: 0, p90: 0.4, min: 0, max: 0.95, validMembers: 100 },
            conditionalQpfIn: { p10: 0.15, p50: 0.42, p90: 0.78, min: 0.05, max: 0.95, validMembers: 35 },
            snowIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
            conditionalSnowIn: { p10: null, p50: null, p90: null, min: null, max: null, validMembers: 0 },
          },
          h72: {
            hours: 72,
            totalMembers: 100,
            validMembers: 100,
            wetMembers: 40,
            agreementPct: 40,
            qpfIn: { p10: 0, p50: 0.05, p90: 0.5, min: 0, max: 1.0, validMembers: 100 },
            conditionalQpfIn: { p10: 0.15, p50: 0.42, p90: 0.78, min: 0.05, max: 1.0, validMembers: 40 },
            snowIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
            conditionalSnowIn: { p10: null, p50: null, p90: null, min: null, max: null, validMembers: 0 },
          },
        },
        hourly: [],
        degradedSources: [],
        fetchedAt: "2026-12-14T12:00:00Z",
      },
      models: null,
      climate: {
        climate: {
          stationId: "KMSP",
          stationName: "Minneapolis-St. Paul Intl",
          isoDate: "2026-12-14",
          dateLabel: "Dec 14",
          periodStartYear: 1872,
          normalHighF: 28,
          normalLowF: 14,
          recordHighF: 54,
          recordHighYear: 2021,
          recordLowF: -21,
          recordLowYear: 1901,
        },
        degradedSources: [],
        fetchedAt: "2026-12-14T12:00:00Z",
      },
    });

    expect(snap.agreementPct).toBe(30);
    expect(snap.conditionalP50In).toBe(0.42);
    expect(snap.decisionTone).toBe("amber");
    expect(snap.decisionHeadline).toContain("Low-probability");
    expect(snap.climateDepartureF).toBe(16);
    expect(snap.bullets.length).toBeGreaterThanOrEqual(4);
  });
});
