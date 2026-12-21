import { describe, expect, it } from "vitest";
import type {
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  WinterMapApiResponse,
} from "@/lib/types/dashboard";
import type { ActiveAlert, ModelSummaryRow, WindowAgreementSummary } from "@/lib/types/weather";
import { buildUpcomingStormBriefing } from "@/services/domain/storm-briefing";

function makeWindow(
  hours: number,
  snow: [number, number, number],
  ex: { ge1: number; ge2: number; ge4: number; ge6: number; ge8: number; ge12: number }
): WindowAgreementSummary {
  return {
    hours,
    totalMembers: 122,
    validMembers: 122,
    wetMembers: snow[2] > 0 ? 90 : 0,
    agreementPct: snow[2] > 0 ? 74 : 0,
    qpfIn: { p10: 0.05, p50: 0.64, p90: 1.42, min: 0, max: 2.0, validMembers: 122 },
    conditionalQpfIn: { p10: 0.2, p50: 0.7, p90: 1.5, min: 0.1, max: 2.0, validMembers: 90 },
    snowIn: {
      p10: snow[0],
      p50: snow[1],
      p90: snow[2],
      min: 0,
      max: snow[2] + 2,
      validMembers: 122,
    },
    conditionalSnowIn: {
      p10: snow[0] + 0.5,
      p50: snow[1] + 0.5,
      p90: snow[2],
      min: 0.2,
      max: snow[2] + 2,
      validMembers: 90,
    },
    snowExceedance: {
      ge1Pct: ex.ge1,
      ge2Pct: ex.ge2,
      ge4Pct: ex.ge4,
      ge6Pct: ex.ge6,
      ge8Pct: ex.ge8,
      ge12Pct: ex.ge12,
    },
  };
}

function makeModel(
  modelId: string,
  label: string,
  snow96hIn: number | null,
  snow48hIn = 0
): ModelSummaryRow {
  return {
    modelId,
    label,
    status: "ok",
    qpf24hIn: 0,
    qpf48hIn: 0,
    qpf72hIn: snow96hIn !== null ? 0.5 : null,
    qpf96hIn: snow96hIn !== null ? 0.8 : null,
    snow24hIn: 0,
    snow48hIn,
    snow72hIn: snow96hIn !== null ? snow96hIn * 0.6 : null,
    snow96hIn,
    minTemp24hF: 18,
    maxTemp24hF: 30,
    maxGust24hMph: 15,
    peakCape24hJKg: 0,
    hourlyPrecipIn: [],
    hourlySnowIn: [],
    hourlyTempF: [],
  };
}

describe("buildUpcomingStormBriefing", () => {
  it("returns null on quiet dry winter days to avoid filler UI copy", () => {
    const dryWin = makeWindow(96, [0, 0, 0], { ge1: 0, ge2: 0, ge4: 0, ge6: 0, ge8: 0, ge12: 0 });
    const result = buildUpcomingStormBriefing({
      alerts: [],
      forecast: {
        lat: 44.98,
        lon: -93.26,
        timezone: "America/Chicago",
        sourceModel: "Open-Meteo Best Match",
        daily: [
          {
            date: "2026-12-21",
            weatherCode: 1,
            tempMaxF: 26,
            tempMinF: 12,
            feelsLikeMaxF: 18,
            feelsLikeMinF: 4,
            precipProbMaxPct: 5,
            precipSumIn: 0,
            snowfallSumIn: 0,
            windMaxMph: 8,
            windGustMaxMph: 14,
            windDirDominantDeg: 300,
            uvIndexMax: 1,
            cloudCoverMeanPct: 20,
            sunrise: "2026-12-21T07:49",
            sunset: "2026-12-21T16:34",
          },
        ],
        hourly: [],
        nwsSnow: null,
        degradedSources: [],
        fetchedAt: "2026-12-21T00:00:00Z",
      },
      ensemble: {
        lat: 44.98,
        lon: -93.26,
        timezone: "America/Chicago",
        totalMembers: 122,
        modelCounts: { gfs_seamless: 31, ecmwf_ifs025: 51, icon_seamless: 40 },
        windows: { h24: dryWin, h48: dryWin, h72: dryWin, h96: dryWin },
        hourly: [],
        degradedSources: [],
        fetchedAt: "2026-12-21T00:00:00Z",
      },
      models: null,
      winterMap: null,
      timezone: "America/Chicago",
      nowMs: Date.parse("2026-12-21T00:00:00Z"),
    });

    expect(result).toBeNull();
  });

  it("synthesizes a plain-English briefing for a major multi-day winter storm with NWS, ensemble, model spread, and WPC odds", () => {
    const h24Dry = makeWindow(24, [0, 0, 0], { ge1: 0, ge2: 0, ge4: 0, ge6: 0, ge8: 0, ge12: 0 });
    const h96Storm = makeWindow(96, [0.2, 3.0, 9.7], {
      ge1: 74,
      ge2: 60,
      ge4: 43,
      ge6: 26,
      ge8: 16,
      ge12: 3,
    });

    const forecast: ForecastApiResponse = {
      lat: 44.9778,
      lon: -93.265,
      timezone: "America/Chicago",
      sourceModel: "Open-Meteo Best Match",
      daily: [
        {
          date: "2026-12-23",
          weatherCode: 75,
          tempMaxF: 28,
          tempMinF: 12,
          feelsLikeMaxF: 16,
          feelsLikeMinF: -4,
          precipProbMaxPct: 80,
          precipSumIn: 0.45,
          snowfallSumIn: 1.2,
          windMaxMph: 20,
          windGustMaxMph: 35,
          windDirDominantDeg: 320,
          uvIndexMax: 1,
          cloudCoverMeanPct: 100,
          sunrise: "2026-12-23T07:50",
          sunset: "2026-12-23T16:35",
        },
      ],
      hourly: [],
      nwsSnow: {
        office: "MPX",
        gridX: 107,
        gridY: 71,
        updatedAt: "2026-12-21T00:00:00Z",
        totalSnow96hIn: 7.0,
        totalIce96hIn: 0,
        totalQpf96hIn: 0.48,
        impliedSlr: 14.6,
        peakWindowStartIso: "2026-12-23T12:00:00Z",
        peakWindowEndIso: "2026-12-23T18:00:00Z",
        peakWindowSnowIn: 2.6,
        daily: [{ date: "2026-12-23", snowIn: 5.7, iceIn: 0, qpfIn: 0.39 }],
        bins: [
          {
            startIso: "2026-12-23T06:00:00Z",
            endIso: "2026-12-23T12:00:00Z",
            snowIn: 1.0,
            iceIn: 0,
            qpfIn: 0.08,
          },
          {
            startIso: "2026-12-23T12:00:00Z",
            endIso: "2026-12-23T18:00:00Z",
            snowIn: 2.6,
            iceIn: 0,
            qpfIn: 0.18,
          },
          {
            startIso: "2026-12-24T00:00:00Z",
            endIso: "2026-12-24T06:00:00Z",
            snowIn: 1.1,
            iceIn: 0,
            qpfIn: 0.07,
          },
        ],
      },
      degradedSources: [],
      fetchedAt: "2026-12-21T00:00:00Z",
    };

    const ensemble: EnsembleApiResponse = {
      lat: 44.9778,
      lon: -93.265,
      timezone: "America/Chicago",
      totalMembers: 122,
      modelCounts: { gfs_seamless: 31, ecmwf_ifs025: 51, icon_seamless: 40 },
      windows: { h24: h24Dry, h48: h24Dry, h72: h96Storm, h96: h96Storm },
      hourly: [],
      degradedSources: [],
      fetchedAt: "2026-12-21T00:00:00Z",
    };

    const models: ModelsApiResponse = {
      lat: 44.9778,
      lon: -93.265,
      timezone: "America/Chicago",
      times: [],
      models: [
        makeModel("ncep_hrrr_conus", "HRRR", null, 0),
        makeModel("gfs_seamless", "GFS", 1.2),
        makeModel("ncep_nbm_conus", "NBM", 5.0),
        makeModel("icon_seamless", "ICON", 7.5),
        makeModel("ecmwf_ifs025", "ECMWF", 10.4),
      ],
      primarySeries: null,
      winter: {
        estimatedSlr: 14,
        slrSource: "thermal-estimate",
        minTemp850C: -14,
        maxTemp850C: 1,
        minFreezingLevelFt: 0,
        rainSnowLineRisk: true,
        dominantPType: "mixed-rain-snow",
        refreezeRisk: "high",
        refreezeReason: "Temps drop to 12° after snow.",
        totalSnowIn: 5.0,
        totalPrecipIn: 0.43,
        windowHours: 96,
        peakSnowRateInPerHr: 1.1,
        peakSnowTime: "2026-12-23T14:00",
        hourly: [],
      },
      degradedSources: [],
      fetchedAt: "2026-12-21T00:00:00Z",
    };

    const winterMap: WinterMapApiResponse = {
      fetchedAt: "2026-12-21T00:00:00Z",
      activePwpfDay: 3,
      activeChartDay: 3,
      pwpfBands: [
        {
          threshold: "snow4",
          day: 3,
          riskLevel: 2,
          label: "Moderate (40–69%)",
          probRangeText: "40–69%",
          validStart: "2026-12-23T00:00:00Z",
          validEnd: "2026-12-24T00:00:00Z",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [-94, 44],
                [-93, 44],
                [-93, 45],
                [-94, 44],
              ],
            ],
          },
        },
      ],
      wsoBands: [],
      chartPrecip: [],
      chartFronts: [],
      chartCenters: [],
      regionalGrid: [],
      pointOdds: {
        snow4PctRange: "40–69%",
        snow8PctRange: "10–39%",
        snow12PctRange: null,
        ice025PctRange: null,
        wsoPct: 30,
        activeDay: 3,
        precipTypeAtPoint: "mix",
      },
      degradedSources: [],
    };

    const briefing = buildUpcomingStormBriefing({
      alerts: [],
      forecast,
      ensemble,
      models,
      winterMap,
      timezone: "America/Chicago",
      nowMs: Date.parse("2026-12-21T00:30:00Z"),
    });

    expect(briefing).not.toBeNull();
    expect(briefing?.tone).toBe("warning");
    expect(briefing?.peakDayLabel).toBe("Wednesday");
    expect(briefing?.headline).toBe("Uncertain winter storm for Wednesday");
    expect(briefing?.timingSummary).toContain("Wednesday");
    expect(briefing?.nwsOfficialText).toContain('~7" snow');
    expect(briefing?.snowRangeText).toBe('Low 0.2" · Likely 3" · High 9.7" snow');
    expect(briefing?.exceedanceText).toContain("NOAA odds: 40–69%");
    expect(briefing?.exceedanceText).toContain('10–39% for 8"+');
    expect(briefing?.exceedanceText).not.toContain("WPC");
    // HRRR (null 96h) must NOT distort model min snow to 0
    expect(briefing?.modelMinSnowIn).toBe(1.2);
    expect(briefing?.modelMaxSnowIn).toBe(10.4);
    expect(briefing?.uncertaintyText).toContain('GFS (1.2")');
    expect(briefing?.uncertaintyText).toContain('ECMWF (10.4")');
    expect(briefing?.uncertaintyText).toContain("rain/snow line");
    expect(briefing?.impactsText).toContain("35 mph");
    expect(briefing?.impactsText).toContain("12°");
    expect(briefing?.hasSpatialBands).toBe(true);

    // Copy-restraint check: no raw P10/P50/P90 or forbidden jargon in visible copy
    const visibleCopy = [
      briefing?.headline,
      briefing?.timingSummary,
      briefing?.snowRangeText,
      briefing?.nwsOfficialText,
      briefing?.exceedanceText,
      briefing?.uncertaintyText,
      briefing?.impactsText,
    ]
      .filter(Boolean)
      .join(" ");
    expect(visibleCopy).not.toContain("P10");
    expect(visibleCopy).not.toContain("P90");
    expect(visibleCopy).not.toContain("ensemble members");
    expect(visibleCopy).not.toContain("° spread");
  });

  it("degrades gracefully without NWS snow or WPC bands and handles ice-only / active alert triggers", () => {
    const h72 = makeWindow(72, [0.5, 2.2, 5.0], {
      ge1: 68,
      ge2: 52,
      ge4: 28,
      ge6: 12,
      ge8: 4,
      ge12: 0,
    });
    const nonUs = buildUpcomingStormBriefing({
      forecast: {
        lat: 45.5,
        lon: -73.5,
        timezone: "America/Toronto",
        sourceModel: "Open-Meteo Best Match",
        daily: [],
        hourly: [
          {
            validTime: "2026-12-23T08:00",
            date: "2026-12-23",
            tempF: 24,
            feelsLikeF: 15,
            dewpointF: 20,
            humidityPct: 85,
            precipProbPct: 75,
            precipIn: 0.08,
            snowfallIn: 0.8,
            weatherCode: 73,
            cloudCoverPct: 100,
            windMph: 14,
            windGustMph: 22,
            windDirDeg: 30,
            isDay: true,
          },
        ],
        degradedSources: [],
        fetchedAt: "2026-12-21T00:00:00Z",
      },
      ensemble: {
        lat: 45.5,
        lon: -73.5,
        timezone: "America/Toronto",
        totalMembers: 122,
        modelCounts: { gfs_seamless: 31, ecmwf_ifs025: 51, icon_seamless: 40 },
        windows: { h24: h72, h48: h72, h72 },
        hourly: [],
        degradedSources: [],
        fetchedAt: "2026-12-21T00:00:00Z",
      },
      models: null,
      winterMap: null,
      timezone: "America/Toronto",
      nowMs: Date.parse("2026-12-21T00:00:00Z"),
    });

    expect(nonUs).not.toBeNull();
    expect(nonUs?.nwsOfficialText).toBeNull();
    expect(nonUs?.exceedanceText).toBe('28% chance of 4"+ snow.');
    expect(nonUs?.hasSpatialBands).toBe(false);

    const watchAlert: ActiveAlert = {
      id: "wsw-1",
      event: "Winter Storm Watch",
      severity: "Severe",
      headline: "Winter Storm Watch issued for Wednesday",
      description: "Heavy snow possible.",
      instruction: null,
      onset: null,
      expires: null,
      senderName: "NWS MPX",
      geometry: null,
    };
    const alertOnly = buildUpcomingStormBriefing({
      alerts: [watchAlert],
      forecast: null,
      ensemble: null,
      models: null,
      winterMap: null,
      timezone: "America/Chicago",
      nowMs: Date.parse("2026-12-21T00:00:00Z"),
    });
    expect(alertOnly?.tone).toBe("watch");
    expect(alertOnly?.headline).toBe("Winter Storm Watch");
  });

  it("handles midnight-crossing bins, ignores dry cold alerts, scopes post-storm cold, and avoids blowing snow on ice-only storms", () => {
    // 1. Dry Cold Weather Advisory must NOT trigger a snow storm card
    const dryColdAlert: ActiveAlert = {
      id: "cwa-1",
      event: "Cold Weather Advisory",
      severity: "Moderate",
      headline: "Cold wind chills to -25F",
      description: "Dry arctic air.",
      instruction: null,
      onset: null,
      expires: null,
      senderName: "NWS MPX",
      geometry: null,
    };
    expect(
      buildUpcomingStormBriefing({
        alerts: [dryColdAlert],
        forecast: null,
        ensemble: null,
        models: null,
        winterMap: null,
        timezone: "America/Chicago",
      })
    ).toBeNull();

    // 2. Midnight-crossing 00Z-06Z peak bin in CST & EST never renders "evening–early"
    const overnightForecast: ForecastApiResponse = {
      lat: 44.98,
      lon: -93.26,
      timezone: "America/Chicago",
      sourceModel: "Open-Meteo Best Match",
      daily: [
        {
          date: "2026-12-21",
          weatherCode: 0,
          tempMaxF: 5,
          tempMinF: -8, // Pre-storm cold Monday (must NOT be called "behind the storm")
          feelsLikeMaxF: -5,
          feelsLikeMinF: -20,
          precipProbMaxPct: 0,
          precipSumIn: 0,
          snowfallSumIn: 0,
          windMaxMph: 10,
          windGustMaxMph: 15,
          windDirDominantDeg: 300,
          uvIndexMax: 1,
          cloudCoverMeanPct: 10,
          sunrise: null,
          sunset: null,
        },
        {
          date: "2026-12-24",
          weatherCode: 1,
          tempMaxF: 22,
          tempMinF: 15.4, // Post-storm Thursday low <= 18F (SHOULD be included!)
          feelsLikeMaxF: 12,
          feelsLikeMinF: 4,
          precipProbMaxPct: 10,
          precipSumIn: 0,
          snowfallSumIn: 0,
          windMaxMph: 14,
          windGustMaxMph: 22,
          windDirDominantDeg: 310,
          uvIndexMax: 1,
          cloudCoverMeanPct: 20,
          sunrise: null,
          sunset: null,
        },
      ],
      hourly: [],
      nwsSnow: {
        office: "MPX",
        gridX: 107,
        gridY: 71,
        updatedAt: "2026-12-21T00:00:00Z",
        totalSnow96hIn: 7.0,
        totalIce96hIn: 0,
        totalQpf96hIn: 0.48,
        impliedSlr: 14.6,
        peakWindowStartIso: "2026-12-24T00:00:00Z", // 18:00 CST Wed / 19:00 EST Wed
        peakWindowEndIso: "2026-12-24T06:00:00Z", // 00:00 CST Thu / 01:00 EST Thu
        peakWindowSnowIn: 3.5,
        daily: [],
        bins: [
          {
            startIso: "2026-12-24T00:00:00Z",
            endIso: "2026-12-24T06:00:00Z",
            snowIn: 3.5,
            iceIn: 0,
            qpfIn: 0.25,
          },
        ],
      },
      degradedSources: [],
      fetchedAt: "2026-12-21T00:00:00Z",
    };

    const cstBrief = buildUpcomingStormBriefing({
      forecast: overnightForecast,
      ensemble: {
        lat: 44.98,
        lon: -93.26,
        timezone: "America/Chicago",
        totalMembers: 100,
        modelCounts: { gfs_seamless: 30, ecmwf_ifs025: 50, icon_seamless: 20 },
        windows: {
          h24: makeWindow(24, [0, 0, 0], { ge1: 0, ge2: 0, ge4: 0, ge6: 0, ge8: 0, ge12: 0 }),
          h48: makeWindow(48, [0, 0, 0], { ge1: 0, ge2: 0, ge4: 0, ge6: 0, ge8: 0, ge12: 0 }),
          h72: makeWindow(72, [0, 2.0, 5.5], {
            ge1: 60,
            ge2: 50,
            ge4: 30,
            ge6: 10,
            ge8: 0,
            ge12: 0,
          }),
          h96: makeWindow(96, [0, 2.0, 5.5], {
            ge1: 60,
            ge2: 50,
            ge4: 30,
            ge6: 10,
            ge8: 0,
            ge12: 0,
          }),
        },
        hourly: [],
        degradedSources: [],
        fetchedAt: "2026-12-21T00:00:00Z",
      },
      models: null,
      timezone: "America/Chicago",
    });
    expect(cstBrief?.timingSummary).toContain("Wednesday evening–night");
    expect(cstBrief?.timingSummary).not.toContain("evening–early");
    expect(cstBrief?.snowRangeText).toBe('Low 0" · Likely 2" · High 5.5" snow');
    // Guarded high-end never sits below official NWS snow (7.0 > 5.5)
    expect(cstBrief?.snowP90In).toBe(7);
    // Uses Thursday 15.4F (15°) rather than pre-storm Monday -8F
    expect(cstBrief?.impactsText).toContain("15° behind the storm");
    expect(cstBrief?.impactsText).not.toContain("-8°");

    const estBrief = buildUpcomingStormBriefing({
      forecast: overnightForecast,
      ensemble: null,
      models: null,
      timezone: "America/New_York",
    });
    expect(estBrief?.timingSummary).toContain("Wednesday evening into early Thursday");
    expect(estBrief?.timingSummary).not.toContain("evening–early");

    // 3. Ice-only storm never mentions "blowing snow" or "eyeing ahead"
    const iceOnly = buildUpcomingStormBriefing({
      forecast: {
        lat: 44.98,
        lon: -93.26,
        timezone: "America/Chicago",
        sourceModel: "Open-Meteo Best Match",
        daily: [
          {
            date: "2026-12-23",
            weatherCode: 66,
            tempMaxF: 31,
            tempMinF: 26,
            feelsLikeMaxF: 22,
            feelsLikeMinF: 16,
            precipProbMaxPct: 80,
            precipSumIn: 0.35,
            snowfallSumIn: 0,
            windMaxMph: 20,
            windGustMaxMph: 32,
            windDirDominantDeg: 90,
            uvIndexMax: 1,
            cloudCoverMeanPct: 100,
            sunrise: null,
            sunset: null,
          },
        ],
        hourly: [],
        nwsSnow: {
          office: "MPX",
          gridX: 107,
          gridY: 71,
          updatedAt: "2026-12-21T00:00:00Z",
          totalSnow96hIn: 0,
          totalIce96hIn: 0.3,
          totalQpf96hIn: 0.35,
          impliedSlr: null,
          peakWindowStartIso: null,
          peakWindowEndIso: null,
          peakWindowSnowIn: null,
          daily: [],
          bins: [],
        },
        degradedSources: [],
        fetchedAt: "2026-12-21T00:00:00Z",
      },
      ensemble: null,
      models: null,
      timezone: "America/Chicago",
    });
    expect(iceOnly?.tone).toBe("warning");
    expect(iceOnly?.snowRangeText).toBe('Freezing rain potential (0.30" ice)');
    expect(iceOnly?.impactsText).not.toContain("blowing snow");
    expect(iceOnly?.impactsText).toContain("32 mph");
    expect(iceOnly?.headline).not.toContain("eyeing ahead");

    // 4. Wide-spread snow storm without peakDay renders "Uncertain winter storm ahead" (not "eyeing ahead")
    const noDayWide = buildUpcomingStormBriefing({
      forecast: null,
      ensemble: {
        lat: 44.98,
        lon: -93.26,
        timezone: "America/Chicago",
        totalMembers: 100,
        modelCounts: { gfs_seamless: 30, ecmwf_ifs025: 50, icon_seamless: 20 },
        windows: {
          h24: makeWindow(24, [0, 0, 0], { ge1: 0, ge2: 0, ge4: 0, ge6: 0, ge8: 0, ge12: 0 }),
          h48: makeWindow(48, [0, 0, 0], { ge1: 0, ge2: 0, ge4: 0, ge6: 0, ge8: 0, ge12: 0 }),
          h72: makeWindow(72, [0.5, 4.0, 9.0], {
            ge1: 80,
            ge2: 70,
            ge4: 50,
            ge6: 30,
            ge8: 15,
            ge12: 0,
          }),
          h96: makeWindow(96, [0.5, 4.0, 9.0], {
            ge1: 80,
            ge2: 70,
            ge4: 50,
            ge6: 30,
            ge8: 15,
            ge12: 0,
          }),
        },
        hourly: [],
        degradedSources: [],
        fetchedAt: "2026-12-21T00:00:00Z",
      },
      models: null,
      timezone: "America/Chicago",
    });
    expect(noDayWide?.headline).toBe("Uncertain winter storm ahead");
  });
});
