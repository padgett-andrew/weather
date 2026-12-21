import { describe, expect, it } from "vitest";
import type { HourlyForecastPoint, ModelSummaryRow } from "@/lib/types/weather";
import {
  buildWeatherNuanceSnapshot,
  computeModelConsensus,
  describeDewPointComfort,
  findPrecipWindows,
} from "@/services/domain/nuance-synthesis";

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

function makeModel(modelId: string, overrides: Partial<ModelSummaryRow> = {}): ModelSummaryRow {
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
    expect(res.label).toBe("");
  });

  it("classifies crisp vs muggy vs tropical dew points accurately", () => {
    expect(describeDewPointComfort(42, 60).label).toBe("Crisp");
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
    expect(res.windowLabel).toBe("Dry");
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

  it("preserves null PoP without emitting peak 0% and reports window-specific QPF on multi-window days", () => {
    const nullPopHours = Array.from({ length: 24 }, (_, i) =>
      i === 10 || i === 11
        ? makeHour(i, { precipProbPct: null, precipIn: 0.08 })
        : makeHour(i, { precipProbPct: null, precipIn: 0 })
    );
    const nullPopRes = findPrecipWindows(nullPopHours);
    expect(nullPopRes.hasWetWindow).toBe(true);
    expect(nullPopRes.peakProbPct).toBeNull();
    expect(nullPopRes.summary).not.toContain("peak 0%");
    expect(nullPopRes.summary).toContain('0.16"');

    // Morning window: 0.40" total (peak 40%); Afternoon window: 0.12" total (peak 70%)
    const twoWindowHours = Array.from({ length: 24 }, (_, i) => {
      if (i === 4 || i === 5) return makeHour(i, { precipProbPct: 40, precipIn: 0.2 });
      if (i === 16 || i === 17) return makeHour(i, { precipProbPct: 70, precipIn: 0.06 });
      return makeHour(i, { precipProbPct: 5, precipIn: 0 });
    });
    const multiRes = findPrecipWindows(twoWindowHours);
    expect(multiRes.windowLabel).toBe("4p–5p");
    expect(multiRes.totalExpectedIn).toBe(0.52);
    expect(multiRes.summary).toContain('~0.12"');
    expect(multiRes.summary).not.toContain('~0.52"');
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
    expect(res.label).toBe("Low agreement");
    expect(res.tone).toBe("amber");
    expect(res.qpfSpreadIn).toBe(0.6);
  });

  it("flags low agreement when 24h is quiet but 96h storm snowfall diverges across models", () => {
    const res = computeModelConsensus([
      makeModel("ncep_hrrr_conus", { maxTemp24hF: 28, qpf24hIn: 0, snow48hIn: 0, snow96hIn: null }),
      makeModel("gfs_seamless", { maxTemp24hF: 29, qpf24hIn: 0, snow48hIn: 0, snow96hIn: 1.2 }),
      makeModel("ncep_nbm_conus", { maxTemp24hF: 30, qpf24hIn: 0, snow48hIn: 0, snow96hIn: 5.0 }),
      makeModel("ecmwf_ifs025", { maxTemp24hF: 29, qpf24hIn: 0, snow48hIn: 0, snow96hIn: 10.4 }),
    ]);
    expect(res.label).toBe("Low agreement");
    expect(res.tone).toBe("amber");
    expect(res.snowSpreadIn).toBe(9.2);
    expect(res.detail).toContain('1.2"–10.4"');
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
            conditionalQpfIn: {
              p10: 0.15,
              p50: 0.42,
              p90: 0.78,
              min: 0.05,
              max: 0.9,
              validMembers: 30,
            },
            snowIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
            conditionalSnowIn: {
              p10: null,
              p50: null,
              p90: null,
              min: null,
              max: null,
              validMembers: 0,
            },
          },
          h48: {
            hours: 48,
            totalMembers: 100,
            validMembers: 100,
            wetMembers: 35,
            agreementPct: 35,
            qpfIn: { p10: 0, p50: 0, p90: 0.4, min: 0, max: 0.95, validMembers: 100 },
            conditionalQpfIn: {
              p10: 0.15,
              p50: 0.42,
              p90: 0.78,
              min: 0.05,
              max: 0.95,
              validMembers: 35,
            },
            snowIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
            conditionalSnowIn: {
              p10: null,
              p50: null,
              p90: null,
              min: null,
              max: null,
              validMembers: 0,
            },
          },
          h72: {
            hours: 72,
            totalMembers: 100,
            validMembers: 100,
            wetMembers: 40,
            agreementPct: 40,
            qpfIn: { p10: 0, p50: 0.05, p90: 0.5, min: 0, max: 1.0, validMembers: 100 },
            conditionalQpfIn: {
              p10: 0.15,
              p50: 0.42,
              p90: 0.78,
              min: 0.05,
              max: 1.0,
              validMembers: 40,
            },
            snowIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
            conditionalSnowIn: {
              p10: null,
              p50: null,
              p90: null,
              min: null,
              max: null,
              validMembers: 0,
            },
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
    expect(snap.decisionHeadline).toContain("Boom-or-bust");
    expect(snap.climateDepartureF).toBe(16);
  });

  it("suppresses redundant dry-day decision detail and uses snow headlines when cold snow is expected", () => {
    const drySnap = buildWeatherNuanceSnapshot({
      observations: null,
      forecast: null,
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
            wetMembers: 0,
            agreementPct: 0,
            qpfIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
            conditionalQpfIn: {
              p10: null,
              p50: null,
              p90: null,
              min: null,
              max: null,
              validMembers: 0,
            },
            snowIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
            conditionalSnowIn: {
              p10: null,
              p50: null,
              p90: null,
              min: null,
              max: null,
              validMembers: 0,
            },
          },
          h48: {
            hours: 48,
            totalMembers: 100,
            validMembers: 100,
            wetMembers: 0,
            agreementPct: 0,
            qpfIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
            conditionalQpfIn: {
              p10: null,
              p50: null,
              p90: null,
              min: null,
              max: null,
              validMembers: 0,
            },
            snowIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
            conditionalSnowIn: {
              p10: null,
              p50: null,
              p90: null,
              min: null,
              max: null,
              validMembers: 0,
            },
          },
          h72: {
            hours: 72,
            totalMembers: 100,
            validMembers: 100,
            wetMembers: 0,
            agreementPct: 0,
            qpfIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
            conditionalQpfIn: {
              p10: null,
              p50: null,
              p90: null,
              min: null,
              max: null,
              validMembers: 0,
            },
            snowIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
            conditionalSnowIn: {
              p10: null,
              p50: null,
              p90: null,
              min: null,
              max: null,
              validMembers: 0,
            },
          },
        },
        hourly: [],
        degradedSources: [],
        fetchedAt: "2026-12-14T12:00:00Z",
      },
      models: null,
      climate: null,
    });

    expect(drySnap.decisionHeadline).toBe("Dry next 24 hours");
    expect(drySnap.decisionDetail).toBe("");

    const snowSnap = buildWeatherNuanceSnapshot({
      observations: null,
      forecast: {
        lat: 44.98,
        lon: -93.26,
        timezone: "America/Chicago",
        sourceModel: "NBM",
        daily: [
          {
            date: "2026-12-14",
            weatherCode: 73,
            tempMaxF: 26,
            tempMinF: 14,
            feelsLikeMaxF: 18,
            feelsLikeMinF: 4,
            precipSumIn: 0.45,
            snowfallSumIn: 2.5,
            precipProbMaxPct: 80,
            windMaxMph: 16,
            windGustMaxMph: 24,
            windDirDominantDeg: 320,
            cloudCoverMeanPct: 95,
            uvIndexMax: 1.0,
            sunrise: "2026-12-14T07:45",
            sunset: "2026-12-14T16:32",
          },
        ],
        hourly: Array.from({ length: 24 }, (_, i) =>
          makeHour(i, { tempF: 24, precipProbPct: 75, precipIn: 0.03, snowfallIn: 0.2 })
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
            wetMembers: 75,
            agreementPct: 75,
            qpfIn: { p10: 0.2, p50: 0.45, p90: 0.7, min: 0.1, max: 0.9, validMembers: 100 },
            conditionalQpfIn: {
              p10: 0.25,
              p50: 0.45,
              p90: 0.72,
              min: 0.15,
              max: 0.9,
              validMembers: 75,
            },
            snowIn: { p10: 1.5, p50: 3.5, p90: 5.5, min: 0.5, max: 7.0, validMembers: 100 },
            conditionalSnowIn: {
              p10: 2.0,
              p50: 4.0,
              p90: 6.0,
              min: 1.0,
              max: 7.0,
              validMembers: 75,
            },
          },
          h48: {
            hours: 48,
            totalMembers: 100,
            validMembers: 100,
            wetMembers: 75,
            agreementPct: 75,
            qpfIn: { p10: 0.2, p50: 0.45, p90: 0.7, min: 0.1, max: 0.9, validMembers: 100 },
            conditionalQpfIn: {
              p10: 0.25,
              p50: 0.45,
              p90: 0.72,
              min: 0.15,
              max: 0.9,
              validMembers: 75,
            },
            snowIn: { p10: 1.5, p50: 3.5, p90: 5.5, min: 0.5, max: 7.0, validMembers: 100 },
            conditionalSnowIn: {
              p10: 2.0,
              p50: 4.0,
              p90: 6.0,
              min: 1.0,
              max: 7.0,
              validMembers: 75,
            },
          },
          h72: {
            hours: 72,
            totalMembers: 100,
            validMembers: 100,
            wetMembers: 75,
            agreementPct: 75,
            qpfIn: { p10: 0.2, p50: 0.45, p90: 0.7, min: 0.1, max: 0.9, validMembers: 100 },
            conditionalQpfIn: {
              p10: 0.25,
              p50: 0.45,
              p90: 0.72,
              min: 0.15,
              max: 0.9,
              validMembers: 75,
            },
            snowIn: { p10: 1.5, p50: 3.5, p90: 5.5, min: 0.5, max: 7.0, validMembers: 100 },
            conditionalSnowIn: {
              p10: 2.0,
              p50: 4.0,
              p90: 6.0,
              min: 1.0,
              max: 7.0,
              validMembers: 75,
            },
          },
        },
        hourly: [],
        degradedSources: [],
        fetchedAt: "2026-12-14T12:00:00Z",
      },
      models: null,
      climate: null,
    });

    expect(snowSnap.decisionHeadline).toBe("Steady snow likely");
    expect(snowSnap.decisionHeadline.toLowerCase()).not.toContain("precip");
  });

  it("never mislabels freezing rain or cold all-rain as snow when thermal profile indicates liquid or ice", () => {
    const wetEnsemble = {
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
          wetMembers: 85,
          agreementPct: 85,
          qpfIn: { p10: 0.25, p50: 0.5, p90: 0.8, min: 0.1, max: 1.0, validMembers: 100 },
          conditionalQpfIn: {
            p10: 0.3,
            p50: 0.55,
            p90: 0.85,
            min: 0.15,
            max: 1.0,
            validMembers: 85,
          },
          snowIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
          conditionalSnowIn: {
            p10: null,
            p50: null,
            p90: null,
            min: null,
            max: null,
            validMembers: 0,
          },
        },
        h48: {
          hours: 48,
          totalMembers: 100,
          validMembers: 100,
          wetMembers: 85,
          agreementPct: 85,
          qpfIn: { p10: 0.25, p50: 0.5, p90: 0.8, min: 0.1, max: 1.0, validMembers: 100 },
          conditionalQpfIn: {
            p10: 0.3,
            p50: 0.55,
            p90: 0.85,
            min: 0.15,
            max: 1.0,
            validMembers: 85,
          },
          snowIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
          conditionalSnowIn: {
            p10: null,
            p50: null,
            p90: null,
            min: null,
            max: null,
            validMembers: 0,
          },
        },
        h72: {
          hours: 72,
          totalMembers: 100,
          validMembers: 100,
          wetMembers: 85,
          agreementPct: 85,
          qpfIn: { p10: 0.25, p50: 0.5, p90: 0.8, min: 0.1, max: 1.0, validMembers: 100 },
          conditionalQpfIn: {
            p10: 0.3,
            p50: 0.55,
            p90: 0.85,
            min: 0.15,
            max: 1.0,
            validMembers: 85,
          },
          snowIn: { p10: 0, p50: 0, p90: 0, min: 0, max: 0, validMembers: 100 },
          conditionalSnowIn: {
            p10: null,
            p50: null,
            p90: null,
            min: null,
            max: null,
            validMembers: 0,
          },
        },
      },
      hourly: [],
      degradedSources: [],
      fetchedAt: "2026-12-14T12:00:00Z",
    };

    const stratiformPrimarySeries = {
      sourceModel: "NBM",
      times: ["2026-12-14T12:00", "2026-12-14T13:00", "2026-12-14T14:00"],
      temp2mC: [0, 0, 0],
      temp850C: [1.5, 1.5, 1.5],
      freezingLevelM: [900, 900, 900],
      precipMm: [4, 4, 4],
      rainMm: [4, 4, 4],
      showersMm: [0, 0, 0],
      snowfallCm: [0, 0, 0],
      capeJKg: [0, 0, 0],
      pressureMslHpa: [1014, 1013, 1012, 1011, 1010, 1009, 1008],
      windGustsMph: [18, 20, 22],
    };

    const freezingRainSnap = buildWeatherNuanceSnapshot({
      observations: null,
      forecast: {
        lat: 44.98,
        lon: -93.26,
        timezone: "America/Chicago",
        sourceModel: "NBM",
        daily: [
          {
            date: "2026-12-14",
            weatherCode: 66,
            tempMaxF: 31,
            tempMinF: 26,
            feelsLikeMaxF: 24,
            feelsLikeMinF: 18,
            precipSumIn: 0.5,
            snowfallSumIn: 0,
            precipProbMaxPct: 85,
            windMaxMph: 14,
            windGustMaxMph: 22,
            windDirDominantDeg: 90,
            cloudCoverMeanPct: 100,
            uvIndexMax: 0.5,
            sunrise: "2026-12-14T07:45",
            sunset: "2026-12-14T16:32",
          },
        ],
        hourly: Array.from({ length: 24 }, (_, i) =>
          makeHour(i, { tempF: 29, precipProbPct: 85, precipIn: 0.05, snowfallIn: 0 })
        ),
        degradedSources: [],
        fetchedAt: "2026-12-14T12:00:00Z",
      },
      ensemble: wetEnsemble,
      models: {
        lat: 44.98,
        lon: -93.26,
        timezone: "America/Chicago",
        times: [],
        models: [],
        primarySeries: stratiformPrimarySeries,
        winter: {
          estimatedSlr: null,
          slrSource: "none",
          minTemp850C: 1.0,
          maxTemp850C: 2.0,
          minFreezingLevelFt: 2500,
          rainSnowLineRisk: true,
          dominantPType: "freezing-rain-risk",
          refreezeRisk: "high",
          refreezeReason: "Temps drop to 26° within 2h after wet weather — black-ice risk.",
          hourly: [],
        },
        degradedSources: [],
        fetchedAt: "2026-12-14T12:00:00Z",
      },
      climate: null,
    });

    expect(freezingRainSnap.decisionHeadline).toBe("Freezing rain likely");
    expect(freezingRainSnap.decisionHeadline).not.toBe("Steady snow likely");

    const coldAllRainSnap = buildWeatherNuanceSnapshot({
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
            tempMaxF: 35,
            tempMinF: 32,
            feelsLikeMaxF: 29,
            feelsLikeMinF: 26,
            precipSumIn: 0.5,
            snowfallSumIn: 0,
            precipProbMaxPct: 85,
            windMaxMph: 12,
            windGustMaxMph: 18,
            windDirDominantDeg: 180,
            cloudCoverMeanPct: 100,
            uvIndexMax: 0.8,
            sunrise: "2026-12-14T07:45",
            sunset: "2026-12-14T16:32",
          },
        ],
        hourly: Array.from({ length: 24 }, (_, i) =>
          makeHour(i, { tempF: 33, precipProbPct: 85, precipIn: 0.05, snowfallIn: 0 })
        ),
        degradedSources: [],
        fetchedAt: "2026-12-14T12:00:00Z",
      },
      ensemble: wetEnsemble,
      models: {
        lat: 44.98,
        lon: -93.26,
        timezone: "America/Chicago",
        times: [],
        models: [],
        primarySeries: stratiformPrimarySeries,
        winter: {
          estimatedSlr: null,
          slrSource: "none",
          minTemp850C: 1.5,
          maxTemp850C: 2.5,
          minFreezingLevelFt: 3000,
          rainSnowLineRisk: false,
          dominantPType: "all-rain",
          refreezeRisk: "none",
          refreezeReason: null,
          hourly: [],
        },
        degradedSources: [],
        fetchedAt: "2026-12-14T12:00:00Z",
      },
      climate: null,
    });

    expect(coldAllRainSnap.decisionHeadline).toBe("Steady rain likely");
    expect(coldAllRainSnap.decisionHeadline).not.toBe("Steady snow likely");
  });
});
