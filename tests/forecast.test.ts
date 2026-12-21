import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getForecast } from "@/app/api/weather/forecast/route";
import {
  computeCurrentTempDotPct,
  computeThermalBarGeometry,
  computeThermalBounds,
  degToCompass16,
  formatDayLabel,
  formatHourTick,
  formatLocalTimeHm,
} from "@/services/domain/forecast-utils";
import { describeWmoCode } from "@/services/domain/wmo-codes";

describe("WMO weather code mapping", () => {
  it("maps sunny, cloudy, rain, snow, and storm codes accurately", () => {
    expect(describeWmoCode(0, true)).toMatchObject({
      shortLabel: "Sunny",
      category: "sunny",
    });
    expect(describeWmoCode(0, false)).toMatchObject({
      shortLabel: "Clear",
      label: "Clear Night",
      category: "sunny",
    });
    expect(describeWmoCode(2, true).category).toBe("partly-cloudy");
    expect(describeWmoCode(3, true)).toMatchObject({
      shortLabel: "Cloudy",
      category: "cloudy",
    });
    expect(describeWmoCode(63, true).category).toBe("rain");
    expect(describeWmoCode(73, true).category).toBe("snow");
    expect(describeWmoCode(95, true).category).toBe("storm");
  });

  it("handles null and unknown codes safely", () => {
    expect(describeWmoCode(null)).toMatchObject({
      code: null,
      category: "unknown",
    });
    expect(describeWmoCode(999)).toMatchObject({
      code: 999,
      category: "unknown",
    });
  });
});

describe("forecast thermal bar and formatting utilities", () => {
  it("computes global bounds while ignoring nulls", () => {
    const bounds = computeThermalBounds([
      { tempMinF: 18, tempMaxF: 34 },
      { tempMinF: null, tempMaxF: null },
      { tempMinF: 10, tempMaxF: 42 },
    ]);
    expect(bounds).toEqual({ globalMinF: 10, globalMaxF: 42 });
  });

  it("returns null bounds when all values are null", () => {
    expect(computeThermalBounds([{ tempMinF: null, tempMaxF: null }])).toEqual({
      globalMinF: null,
      globalMaxF: null,
    });
  });

  it("computes normalized thermal bar geometry and current temp dot", () => {
    const bounds = { globalMinF: 10, globalMaxF: 50 };
    const geom = computeThermalBarGeometry(20, 40, bounds);
    expect(geom).not.toBeNull();
    expect(geom?.leftPct).toBe(25);
    expect(geom?.widthPct).toBe(50);
    expect(geom?.gradientCss).toContain("linear-gradient");

    expect(computeCurrentTempDotPct(30, bounds)).toBe(50);
    expect(computeCurrentTempDotPct(null, bounds)).toBeNull();
  });

  it("formats compass directions and dates/times deterministically", () => {
    expect(degToCompass16(0)).toBe("N");
    expect(degToCompass16(315)).toBe("NW");
    expect(degToCompass16(null)).toBe("—");

    expect(formatDayLabel("2026-11-20", 0).weekday).toBe("Today");
    expect(formatDayLabel("2026-11-21", 1).weekday).toBe("Sat");
    expect(formatLocalTimeHm("2026-11-20T07:18")).toBe("7:18 AM");
    expect(formatLocalTimeHm("2026-11-20T16:39")).toBe("4:39 PM");
    expect(formatHourTick("2026-11-20T00:00", false)).toBe("12a");
    expect(formatHourTick("2026-11-20T15:00", true)).toBe("11/20 3p");
  });
});

describe("/api/weather/forecast route handler", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects invalid days, coordinates, or NWS gridpoint parameters with 400", async () => {
    const badDays = await getForecast(new Request("http://localhost/api/weather/forecast?days=15"));
    expect(badDays.status).toBe(400);

    const badCoords = await getForecast(
      new Request("http://localhost/api/weather/forecast?lat=90&lon=0")
    );
    expect(badCoords.status).toBe(400);

    const badGrid = await getForecast(
      new Request("http://localhost/api/weather/forecast?office=ZZZ&gridX=10&gridY=10")
    );
    expect(badGrid.status).toBe(400);
  });

  it("parses Open-Meteo daily & hourly payload alongside NWS gridpoints snow and preserves nulls", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("api.weather.gov/gridpoints")) {
        const startIso = new Date(Date.now() + 24 * 3_600_000).toISOString();
        return Response.json({
          properties: {
            updateTime: new Date().toISOString(),
            snowfallAmount: {
              uom: "wmoUnit:mm",
              values: [{ validTime: `${startIso}/PT6H`, value: 127 }],
            },
            quantitativePrecipitation: {
              uom: "wmoUnit:mm",
              values: [{ validTime: `${startIso}/PT6H`, value: 10.16 }],
            },
          },
        });
      }
      return Response.json({
        timezone: "America/Chicago",
        daily: {
          time: ["2026-11-20", "2026-11-21"],
          weather_code: [1, 71],
          temperature_2m_max: [5.0, null],
          temperature_2m_min: [-2.0, -5.0],
          apparent_temperature_max: [2.0, -4.0],
          apparent_temperature_min: [-6.0, -10.0],
          sunrise: ["2026-11-20T07:18", "2026-11-21T07:20"],
          sunset: ["2026-11-20T16:39", "2026-11-21T16:38"],
          uv_index_max: [2.4, 1.1],
          precipitation_sum: [0, 5.08],
          snowfall_sum: [0, 5.08],
          precipitation_probability_max: [10, 80],
          wind_speed_10m_max: [20, 32],
          wind_gusts_10m_max: [35, 50],
          wind_direction_10m_dominant: [315, 290],
        },
        hourly: {
          time: ["2026-11-20T12:00", "2026-11-20T13:00", "2026-11-21T12:00"],
          temperature_2m: [4.0, 5.0, -3.0],
          apparent_temperature: [1.0, 2.0, -8.0],
          dew_point_2m: [-2.0, -2.0, -5.0],
          relative_humidity_2m: [60, 58, 85],
          precipitation_probability: [5, 10, 75],
          precipitation: [0, 0, 2.54],
          snowfall: [0, 0, 2.54],
          weather_code: [1, 2, 71],
          cloud_cover: [20, 40, 100],
          wind_speed_10m: [16, 18, 28],
          wind_gusts_10m: [25, 30, 45],
          wind_direction_10m: [310, 315, 290],
          is_day: [1, 1, 1],
        },
      });
    });

    const res = await getForecast(new Request("http://localhost/api/weather/forecast?days=10"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=900");

    const data = (await res.json()) as {
      daily: {
        date: string;
        tempMaxF: number | null;
        tempMinF: number | null;
        precipSumIn: number | null;
        snowfallSumIn: number | null;
        cloudCoverMeanPct: number | null;
      }[];
      hourly: { tempF: number | null; precipIn: number | null }[];
      nwsSnow: { totalSnow96hIn: number | null; impliedSlr: number | null } | null;
      degradedSources: string[];
    };

    expect(data.degradedSources).toEqual([]);
    expect(data.daily).toHaveLength(2);
    expect(data.daily[0]?.tempMaxF).toBe(41);
    expect(data.daily[0]?.tempMinF).toBe(28.4);
    expect(data.daily[0]?.cloudCoverMeanPct).toBe(30);
    // Null must stay null, never coerced to 0
    expect(data.daily[1]?.tempMaxF).toBeNull();
    expect(data.daily[1]?.precipSumIn).toBe(0.2);
    expect(data.daily[1]?.snowfallSumIn).toBe(2);
    expect(data.hourly).toHaveLength(3);
    expect(data.hourly[2]?.precipIn).toBe(0.1);
    expect(data.nwsSnow?.totalSnow96hIn).toBe(5);
    expect(data.nwsSnow?.impliedSlr).toBe(12.5);
  });

  it("degrades gracefully when Open-Meteo and NWS return 503", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response("Service Unavailable", { status: 503 })
    );

    const res = await getForecast(new Request("http://localhost/api/weather/forecast"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      daily: unknown[];
      hourly: unknown[];
      nwsSnow: unknown;
      degradedSources: string[];
    };
    expect(data.daily).toEqual([]);
    expect(data.hourly).toEqual([]);
    expect(data.nwsSnow).toBeNull();
    expect(data.degradedSources[0]).toContain("10-Day Forecast");
  });
});
