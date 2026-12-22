import { z } from "zod";
import type { DailyForecastPoint, HourlyForecastPoint } from "@/lib/types/weather";
import { fetchJson } from "@/providers/http";
import { cmToIn, cToF, kmhToMph, mmToIn, round } from "@/services/domain/units";

const numArraySchema = z.array(z.number().nullable()).optional();
const strArraySchema = z.array(z.string().nullable()).optional();

const forecastResponseSchema = z.object({
  timezone: z.string().optional(),
  daily: z
    .object({
      time: z.array(z.string()),
      weather_code: numArraySchema,
      temperature_2m_max: numArraySchema,
      temperature_2m_min: numArraySchema,
      apparent_temperature_max: numArraySchema,
      apparent_temperature_min: numArraySchema,
      sunrise: strArraySchema,
      sunset: strArraySchema,
      uv_index_max: numArraySchema,
      precipitation_sum: numArraySchema,
      snowfall_sum: numArraySchema,
      precipitation_probability_max: numArraySchema,
      wind_speed_10m_max: numArraySchema,
      wind_gusts_10m_max: numArraySchema,
      wind_direction_10m_dominant: numArraySchema,
    })
    .optional(),
  hourly: z
    .object({
      time: z.array(z.string()),
      temperature_2m: numArraySchema,
      apparent_temperature: numArraySchema,
      dew_point_2m: numArraySchema,
      relative_humidity_2m: numArraySchema,
      precipitation_probability: numArraySchema,
      precipitation: numArraySchema,
      snowfall: numArraySchema,
      weather_code: numArraySchema,
      cloud_cover: numArraySchema,
      wind_speed_10m: numArraySchema,
      wind_gusts_10m: numArraySchema,
      wind_direction_10m: numArraySchema,
      is_day: numArraySchema,
    })
    .optional(),
});

type ForecastResponsePayload = z.infer<typeof forecastResponseSchema>;

export interface TenDayForecastResult {
  readonly sourceModel: string;
  readonly timezone: string;
  readonly daily: readonly DailyForecastPoint[];
  readonly hourly: readonly HourlyForecastPoint[];
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

const DAILY_VARS = [
  "weather_code",
  "temperature_2m_max",
  "temperature_2m_min",
  "apparent_temperature_max",
  "apparent_temperature_min",
  "sunrise",
  "sunset",
  "uv_index_max",
  "precipitation_sum",
  "snowfall_sum",
  "precipitation_probability_max",
  "wind_speed_10m_max",
  "wind_gusts_10m_max",
  "wind_direction_10m_dominant",
];

const HOURLY_VARS = [
  "temperature_2m",
  "apparent_temperature",
  "dew_point_2m",
  "relative_humidity_2m",
  "precipitation_probability",
  "precipitation",
  "snowfall",
  "weather_code",
  "cloud_cover",
  "wind_speed_10m",
  "wind_gusts_10m",
  "wind_direction_10m",
  "is_day",
];

function at<T>(arr: readonly (T | null)[] | undefined, idx: number): T | null {
  if (!arr || idx < 0 || idx >= arr.length) return null;
  const val = arr[idx];
  return val === undefined ? null : val;
}

function roundOrNull(val: number | null, decimals = 0): number | null {
  if (val === null || Number.isNaN(val)) return null;
  return round(val, decimals);
}

function normalizeHourlyForecast(h: NonNullable<ForecastResponsePayload["hourly"]>): {
  hourly: HourlyForecastPoint[];
  cloudByDate: Map<string, number[]>;
} {
  const hourly: HourlyForecastPoint[] = [];
  const cloudByDate = new Map<string, number[]>();

  for (let i = 0; i < h.time.length; i++) {
    const validTime = h.time[i];
    if (validTime === undefined) continue;
    const date = validTime.slice(0, 10);
    const cloud = roundOrNull(at(h.cloud_cover, i), 0);
    if (cloud !== null) {
      const bucket = cloudByDate.get(date);
      if (bucket) bucket.push(cloud);
      else cloudByDate.set(date, [cloud]);
    }

    const isDayVal = at(h.is_day, i);
    hourly.push({
      validTime,
      date,
      tempF: cToF(at(h.temperature_2m, i)),
      feelsLikeF: cToF(at(h.apparent_temperature, i)),
      dewpointF: cToF(at(h.dew_point_2m, i)),
      humidityPct: roundOrNull(at(h.relative_humidity_2m, i), 0),
      precipProbPct: roundOrNull(at(h.precipitation_probability, i), 0),
      precipIn: mmToIn(at(h.precipitation, i)),
      snowfallIn: cmToIn(at(h.snowfall, i)),
      weatherCode: at(h.weather_code, i),
      cloudCoverPct: cloud,
      windMph: kmhToMph(at(h.wind_speed_10m, i)),
      windGustMph: kmhToMph(at(h.wind_gusts_10m, i)),
      windDirDeg: roundOrNull(at(h.wind_direction_10m, i), 0),
      isDay: isDayVal === null ? true : isDayVal === 1,
    });
  }

  return { hourly, cloudByDate };
}

function normalizeDailyForecast(
  d: NonNullable<ForecastResponsePayload["daily"]>,
  cloudByDate: Map<string, number[]>
): DailyForecastPoint[] {
  const daily: DailyForecastPoint[] = [];
  for (let i = 0; i < d.time.length; i++) {
    const date = d.time[i];
    if (date === undefined) continue;
    const clouds = cloudByDate.get(date);
    const cloudCoverMeanPct =
      clouds && clouds.length > 0
        ? Math.round(clouds.reduce((acc, v) => acc + v, 0) / clouds.length)
        : null;

    daily.push({
      date,
      weatherCode: at(d.weather_code, i),
      tempMaxF: cToF(at(d.temperature_2m_max, i)),
      tempMinF: cToF(at(d.temperature_2m_min, i)),
      feelsLikeMaxF: cToF(at(d.apparent_temperature_max, i)),
      feelsLikeMinF: cToF(at(d.apparent_temperature_min, i)),
      precipProbMaxPct: roundOrNull(at(d.precipitation_probability_max, i), 0),
      precipSumIn: mmToIn(at(d.precipitation_sum, i)),
      snowfallSumIn: cmToIn(at(d.snowfall_sum, i)),
      windMaxMph: kmhToMph(at(d.wind_speed_10m_max, i)),
      windGustMaxMph: kmhToMph(at(d.wind_gusts_10m_max, i)),
      windDirDominantDeg: roundOrNull(at(d.wind_direction_10m_dominant, i), 0),
      uvIndexMax: roundOrNull(at(d.uv_index_max, i), 1),
      cloudCoverMeanPct,
      sunrise: at(d.sunrise, i),
      sunset: at(d.sunset, i),
    });
  }
  return daily;
}

export async function fetchOpenMeteoForecast(
  lat: number,
  lon: number,
  timezone: string,
  days = 10
): Promise<TenDayForecastResult> {
  const fetchedAt = new Date().toISOString();
  const clampedDays = Math.max(1, Math.min(10, Math.round(days)));
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    daily: DAILY_VARS.join(","),
    hourly: HOURLY_VARS.join(","),
    timezone,
    forecast_days: String(clampedDays),
  });
  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;

  try {
    const raw = await fetchJson("open-meteo:forecast", url, { timeoutMs: 9000 });
    const parsed = forecastResponseSchema.parse(raw);

    const { hourly, cloudByDate } = parsed.hourly
      ? normalizeHourlyForecast(parsed.hourly)
      : { hourly: [], cloudByDate: new Map<string, number[]>() };
    const daily = parsed.daily ? normalizeDailyForecast(parsed.daily, cloudByDate) : [];

    if (daily.length === 0 && hourly.length === 0) {
      return {
        sourceModel: "Open-Meteo Best Match",
        timezone: parsed.timezone ?? timezone,
        daily: [],
        hourly: [],
        degradedSources: ["10-Day Forecast (Empty upstream response)"],
        fetchedAt,
      };
    }

    return {
      sourceModel: "Open-Meteo Best Match",
      timezone: parsed.timezone ?? timezone,
      daily,
      hourly,
      degradedSources: [],
      fetchedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unavailable";
    return {
      sourceModel: "Open-Meteo Best Match",
      timezone,
      daily: [],
      hourly: [],
      degradedSources: [`10-Day Forecast (${msg})`],
      fetchedAt,
    };
  }
}
