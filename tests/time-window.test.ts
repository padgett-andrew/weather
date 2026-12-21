import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getEnsemble } from "@/app/api/weather/ensemble/route";
import { sliceForecastHourlyScope } from "@/components/ForecastGraphs";
import type { HourlyForecastPoint, WindowAgreementSummary } from "@/lib/types/weather";
import { fetchOpenMeteoModels } from "@/providers/open-meteo/models";
import { buildPercentileBand } from "@/services/domain/ensemble-stats";
import { buildWeatherNuanceSnapshot, findPrecipWindows } from "@/services/domain/nuance-synthesis";
import { classifyPressureTrend, deconstructPop } from "@/services/domain/pop-deconstruct";
import {
  findCurrentHourIndex,
  findTodayDailyIndex,
  selectCurrentHourlyPoint,
} from "@/services/domain/time-window";

/**
 * Generates `count` local hourly ISO timestamps starting at 2026-12-17T00:00
 * (matching Open-Meteo's midnight-anchored `forecast_days` output).
 */
function buildMidnightTimes(count: number): string[] {
  const baseMs = Date.UTC(2026, 11, 17, 0, 0, 0);
  return Array.from({ length: count }, (_, i) => {
    const dt = new Date(baseMs + i * 3_600_000);
    return dt.toISOString().slice(0, 16);
  });
}

function makeHourlyForecastSeries(count: number): HourlyForecastPoint[] {
  const times = buildMidnightTimes(count);
  return times.map((validTime, idx) => {
    const hourOfDay = idx % 24;
    const isDay = hourOfDay >= 7 && hourOfDay <= 17;
    const isMorning = idx < 15;
    return {
      validTime,
      date: validTime.slice(0, 10),
      tempF: isMorning ? 15 : 42,
      feelsLikeF: isMorning ? 5 : 38,
      dewpointF: isMorning ? 10 : 28,
      humidityPct: 60,
      // Heavy elapsed morning rain (03:00–05:00), dry in rolling [15:00, +24h)
      precipProbPct: idx >= 3 && idx <= 5 ? 90 : 5,
      precipIn: idx >= 3 && idx <= 5 ? 0.2 : 0,
      snowfallIn: 0,
      weatherCode: isMorning ? 63 : 1,
      cloudCoverPct: isMorning ? 95 : 20,
      windMph: 8,
      windGustMph: 14,
      windDirDeg: 270,
      isDay,
    };
  });
}

function makeWindow(agreementPct: number): WindowAgreementSummary {
  return {
    hours: 24,
    totalMembers: 100,
    validMembers: 100,
    wetMembers: agreementPct,
    agreementPct,
    qpfIn: buildPercentileBand([0, 0, 0.2]),
    conditionalQpfIn: buildPercentileBand([0.2]),
    snowIn: buildPercentileBand([0]),
    conditionalSnowIn: buildPercentileBand([]),
  };
}

// 2026-12-17 15:00 CST (America/Chicago, UTC-6) === 2026-12-17T21:00:00Z
const AFTERNOON_3PM_CST = new Date("2026-12-17T21:15:00Z");

describe("rolling current-hour time-slicing regressions (15:00 local on 00:00-anchored series)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("selects 15:00 daytime point (isDay=true, feelsLikeF=38) instead of 00:00 midnight", () => {
    const hourly = makeHourlyForecastSeries(72);
    const times = hourly.map((h) => h.validTime);

    expect(
      findCurrentHourIndex(times, {
        timezone: "America/Chicago",
        now: AFTERNOON_3PM_CST,
      })
    ).toBe(15);

    const nowPt = selectCurrentHourlyPoint(hourly, {
      timezone: "America/Chicago",
      now: AFTERNOON_3PM_CST,
    });
    expect(nowPt?.validTime).toBe("2026-12-17T15:00");
    expect(nowPt?.isDay).toBe(true);
    expect(nowPt?.feelsLikeF).toBe(38);
    expect(nowPt?.tempF).toBe(42);
  });

  it("computes 6h MSLP trend and 24h CAPE/showers from [15:00, +6h/+24h] rather than elapsed midnight-6AM", () => {
    const times = buildMidnightTimes(72);
    // Morning 00:00..06:00: rising rapidly (+6 hPa) and old CAPE spike (1800 J/kg)
    // Afternoon 15:00..21:00: falling rapidly (-6 hPa) and modest CAPE (300 J/kg)
    const pressure = times.map((_, i) => {
      if (i <= 6) return 1010 + i; // +6 hPa morning rise
      if (i >= 15 && i <= 21) return 1016 - (i - 15); // -6 hPa afternoon fall
      return 1010;
    });
    const cape = times.map((_, i) => (i === 2 ? 1800 : i === 18 ? 300 : 0));
    const rain = times.map((_, i) => (i === 3 ? 12 : i === 19 ? 4 : 0));
    const showers = times.map(() => 0);

    const morningTrend = classifyPressureTrend(pressure, 0);
    expect(morningTrend).toEqual({ label: "rising-rapidly", delta6hHpa: 6 });

    const afternoonPop = deconstructPop({
      window24h: makeWindow(70),
      times,
      timezone: "America/Chicago",
      now: AFTERNOON_3PM_CST,
      rainMm: rain,
      showersMm: showers,
      capeJKg: cape,
      pressureMslHpa: pressure,
    });

    expect(afternoonPop.pressureTrend).toBe("falling-rapidly");
    expect(afternoonPop.pressureDelta6hHpa).toBe(-6);
    expect(afternoonPop.peakCapeJKg).toBe(300);
  });

  it("evaluates rolling next-24h precip timing from 15:00 and ignores elapsed morning rain", () => {
    const hourly = makeHourlyForecastSeries(72);
    // Elapsed morning 03:00-05:00 had 90% / 0.20", rolling 15:00..+24h is dry
    const dryAfternoon = findPrecipWindows(hourly, {
      timezone: "America/Chicago",
      now: AFTERNOON_3PM_CST,
    });
    expect(dryAfternoon.hasWetWindow).toBe(false);
    expect(dryAfternoon.windowLabel).toBe("Dry");
    expect(dryAfternoon.totalExpectedIn).toBe(0);

    // Add overnight rain at hour index 28 (tomorrow 04:00, inside [15:00, 15:00+24h))
    const withOvernightRain = hourly.map((h, i) =>
      i === 28 || i === 29 ? { ...h, precipProbPct: 65, precipIn: 0.12 } : h
    );
    const overnight = findPrecipWindows(withOvernightRain, {
      timezone: "America/Chicago",
      now: AFTERNOON_3PM_CST,
    });
    expect(overnight.hasWetWindow).toBe(true);
    expect(overnight.peakProbPct).toBe(65);
    expect(overnight.totalExpectedIn).toBe(0.24);
    expect(overnight.windowLabel).toBe("4a–5a");

    // buildWeatherNuanceSnapshot also anchors dew point and precip timing to 15:00
    const snap = buildWeatherNuanceSnapshot({
      observations: null,
      forecast: {
        lat: 44.9778,
        lon: -93.265,
        timezone: "America/Chicago",
        sourceModel: "Open-Meteo",
        daily: [],
        hourly,
        degradedSources: [],
        fetchedAt: AFTERNOON_3PM_CST.toISOString(),
      },
      ensemble: null,
      models: null,
      climate: null,
      now: AFTERNOON_3PM_CST,
    });
    expect(snap.dewPointComfort.dewpointF).toBe(28);
    expect(snap.precipTiming.hasWetWindow).toBe(false);
  });

  it("slices ForecastGraphs 48h scope forward from 15:00 instead of 00:00", () => {
    const hourly = makeHourlyForecastSeries(96);
    const slice48 = sliceForecastHourlyScope(hourly, "48h", null, {
      timezone: "America/Chicago",
      now: AFTERNOON_3PM_CST,
    });
    expect(slice48).toHaveLength(48);
    expect(slice48[0]?.validTime).toBe("2026-12-17T15:00");
    expect(slice48[47]?.validTime).toBe("2026-12-19T14:00");
  });

  it("anchors fetchOpenMeteoModels 24h/48h/72h/96h QPF, temps, and primarySeries to 15:00", async () => {
    const times = buildMidnightTimes(120);
    // Morning 00:00..14:00: cold (-15°C = 5°F) and heavy rain (25.4 mm = 1.00")
    // Rolling [15:00, 15:00+24h): warm (10°C = 50°F) and 6.35 mm (= 0.25")
    // Rolling [+24h, +48h): extra 6.35 mm (= 0.25", so 48h = 0.50")
    // Rolling [+72h, +96h): extra 6.35 mm (= 0.25", so 96h = 0.75")
    const tempsC = times.map((_, i) => (i < 15 ? -15 : 10));
    const precipMm = times.map((_, i) => {
      if (i === 4) return 25.4; // Elapsed morning rain
      if (i === 20) return 6.35; // Inside rolling 24h
      if (i === 45) return 6.35; // Inside rolling 48h
      if (i === 95) return 6.35; // Inside rolling 96h (+80h from 15:00)
      return 0;
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({
        timezone: "America/Chicago",
        hourly: {
          time: times,
          temperature_2m: tempsC,
          precipitation: precipMm,
          rain: precipMm,
          showers: times.map(() => 0),
          snowfall: times.map(() => 0),
          pressure_msl: times.map(() => 1015),
          wind_gusts_10m: times.map(() => 20),
          cape: times.map(() => 0),
          temperature_850hPa: times.map(() => 2),
          freezing_level_height: times.map(() => 2000),
        },
      })
    );

    const res = await fetchOpenMeteoModels(
      44.9778,
      -93.265,
      "America/Chicago",
      5,
      AFTERNOON_3PM_CST
    );
    expect(res.times[0]).toBe("2026-12-17T15:00");
    expect(res.times).toHaveLength(96);
    expect(res.primarySeries?.times[0]).toBe("2026-12-17T15:00");

    const gfs = res.models.find((m) => m.modelId === "gfs_seamless");
    expect(gfs?.qpf24hIn).toBe(0.25);
    expect(gfs?.qpf48hIn).toBe(0.5);
    expect(gfs?.qpf72hIn).toBe(0.5);
    expect(gfs?.qpf96hIn).toBe(0.75);
    expect(gfs?.minTemp24hF).toBe(50);
    expect(gfs?.maxTemp24hF).toBe(50);
  });

  it("anchors /api/weather/ensemble 24h/48h/72h/96h windows to 15:00 and excludes elapsed morning precip", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(AFTERNOON_3PM_CST);

    const times = buildMidnightTimes(120);
    // Elapsed morning hour 4 had 25.4mm across all members; [15:00, +24h) is dry;
    // hour 45 (+30h) has 12.7mm; hour 95 (+80h) has 12.7mm
    const precip = times.map((_, i) => (i === 4 ? 25.4 : i === 45 || i === 95 ? 12.7 : 0));
    const snow = times.map(() => 0);

    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({
        timezone: "America/Chicago",
        hourly: {
          time: times,
          precipitation: precip,
          snowfall: snow,
          precipitation_member01: precip,
          snowfall_member01: snow,
        },
      })
    );

    const res = await getEnsemble(
      new Request(
        "http://localhost/api/weather/ensemble?lat=44.9778&lon=-93.265&tz=America/Chicago"
      )
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      hourly: { validTime: string }[];
      windows: {
        h24: { agreementPct: number | null; qpfIn: { p50: number | null } };
        h48: { agreementPct: number | null; qpfIn: { p50: number | null } };
        h72: { agreementPct: number | null; qpfIn: { p50: number | null } };
        h96?: { agreementPct: number | null; qpfIn: { p50: number | null } };
      };
    };

    expect(body.hourly[0]?.validTime).toBe("2026-12-17T15:00");
    expect(body.hourly).toHaveLength(96);
    expect(body.windows.h24.agreementPct).toBe(0);
    expect(body.windows.h24.qpfIn.p50).toBe(0);
    expect(body.windows.h48.agreementPct).toBe(100);
    expect(body.windows.h48.qpfIn.p50).toBe(0.5);
    expect(body.windows.h72.qpfIn.p50).toBe(0.5);
    expect(body.windows.h96?.qpfIn.p50).toBe(1);
  });

  it("distinguishes first vs second 1:00 AM on DST fall-back, clamps slightly stale series to end, and resolves today after midnight rollover", () => {
    const dstTimes = [
      "2026-11-01T00:00",
      "2026-11-01T01:00", // 1st 1:00 AM (CDT, 06:00Z)
      "2026-11-01T01:00", // 2nd 1:00 AM (CST, 07:00Z)
      "2026-11-01T02:00",
    ];
    expect(
      findCurrentHourIndex(dstTimes, {
        timezone: "America/Chicago",
        now: new Date("2026-11-01T06:15:00Z"),
      })
    ).toBe(1);
    expect(
      findCurrentHourIndex(dstTimes, {
        timezone: "America/Chicago",
        now: new Date("2026-11-01T07:15:00Z"),
      })
    ).toBe(2);

    // Slightly stale series (2h past lastKey) clamps to final index rather than jumping back to 0
    expect(
      findCurrentHourIndex(dstTimes, {
        timezone: "America/Chicago",
        now: new Date("2026-11-01T10:15:00Z"), // 04:15 CST
      })
    ).toBe(3);

    // Midnight SWR rollover: daily[0] is yesterday, daily[1] is today
    const daily = [{ date: "2026-12-17" }, { date: "2026-12-18" }, { date: "2026-12-19" }];
    expect(
      findTodayDailyIndex(daily, {
        timezone: "America/Chicago",
        now: new Date("2026-12-18T06:10:00Z"), // 00:10 CST on Dec 18
      })
    ).toBe(1);
  });
});
