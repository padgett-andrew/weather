import { z } from "zod";
import type { LocationPreviewItem } from "@/lib/types/weather";
import { fetchJson } from "@/providers/http";
import { cmToIn, cToF, kmhToMph, mmToIn } from "@/services/domain/units";
import { describeWmoCode } from "@/services/domain/wmo-codes";

export interface PreviewCoordInput {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
}

export interface ScoredLocationPreview extends LocationPreviewItem {
  readonly activityScore: number;
}

const previewPointSchema = z.object({
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  current: z
    .object({
      temperature_2m: z.number().nullable().optional(),
      weather_code: z.number().nullable().optional(),
      is_day: z.number().nullable().optional(),
      wind_gusts_10m: z.number().nullable().optional(),
    })
    .optional(),
  daily: z
    .object({
      temperature_2m_max: z.array(z.number().nullable()).optional(),
      temperature_2m_min: z.array(z.number().nullable()).optional(),
      precipitation_sum: z.array(z.number().nullable()).optional(),
      snowfall_sum: z.array(z.number().nullable()).optional(),
    })
    .optional(),
});

const batchPreviewSchema = z.union([previewPointSchema, z.array(previewPointSchema)]);

const isSnowCode = (c: number) => (c >= 71 && c <= 77) || c === 85 || c === 86;
const isRainCode = (c: number) => (c >= 61 && c <= 65) || (c >= 80 && c <= 82);

function scoreWeatherActivity(params: {
  readonly weatherCode: number | null;
  readonly tempF: number | null;
  readonly gustMph: number | null;
  readonly precipIn: number;
  readonly snowIn: number;
}): { readonly score: number; readonly highlight: string | null } {
  const code = params.weatherCode ?? -1;
  const gust = params.gustMph ?? 0;
  const rules: readonly {
    readonly match: boolean;
    readonly score: number;
    readonly highlight: string;
  }[] = [
    { match: code >= 95, score: 100, highlight: "Thunderstorms" },
    {
      match: params.snowIn >= 2,
      score: 92 + Math.min(8, params.snowIn),
      highlight: `${Math.round(params.snowIn)}" snow`,
    },
    { match: code === 66 || code === 67, score: 90, highlight: "Freezing rain" },
    { match: isSnowCode(code) || params.snowIn >= 0.3, score: 82, highlight: "Snow" },
    { match: params.precipIn >= 0.5, score: 75, highlight: "Heavy rain" },
    { match: isRainCode(code) || params.precipIn >= 0.1, score: 62, highlight: "Rain" },
    { match: gust >= 32, score: 58, highlight: `Gusts ${Math.round(gust)} mph` },
    { match: params.tempF !== null && params.tempF <= 12, score: 54, highlight: "Bitter cold" },
    { match: params.tempF !== null && params.tempF >= 96, score: 54, highlight: "Extreme heat" },
    { match: code >= 51 && code <= 57, score: 44, highlight: "Drizzle" },
    { match: code === 45 || code === 48, score: 40, highlight: "Fog" },
    { match: gust >= 22, score: 34, highlight: "Breezy" },
  ];
  const hit = rules.find((r) => r.match);
  return hit ? { score: hit.score, highlight: hit.highlight } : { score: 10, highlight: null };
}

/**
 * Fetches live temperature, condition icon, daily high/low, and activity score
 * for up to 12 locations in a single batched Open-Meteo call.
 */
export async function fetchBatchLocationPreviews(
  targets: readonly PreviewCoordInput[]
): Promise<ScoredLocationPreview[]> {
  if (targets.length === 0) return [];
  const clamped = targets.slice(0, 12);
  const params = new URLSearchParams({
    latitude: clamped.map((t) => t.lat.toFixed(4)).join(","),
    longitude: clamped.map((t) => t.lon.toFixed(4)).join(","),
    current: "temperature_2m,weather_code,is_day,wind_gusts_10m",
    daily: "temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum",
    forecast_days: "2",
    timezone: "auto",
  });
  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
  const raw = await fetchJson("open-meteo:location-previews", url, { timeoutMs: 6000, retries: 0 });
  const parsed = batchPreviewSchema.parse(raw);
  const rows = Array.isArray(parsed) ? parsed : [parsed];

  return clamped.map((target, idx) => {
    const row = rows[idx];
    const tempF = cToF(row?.current?.temperature_2m ?? null);
    const tempMaxF = cToF(row?.daily?.temperature_2m_max?.[0] ?? null);
    const tempMinF = cToF(row?.daily?.temperature_2m_min?.[0] ?? null);
    const weatherCode = row?.current?.weather_code ?? null;
    const isDay =
      row?.current?.is_day === undefined || row?.current?.is_day === null
        ? true
        : row.current.is_day === 1;
    const gustMph = kmhToMph(row?.current?.wind_gusts_10m ?? null);
    const precipIn = mmToIn(row?.daily?.precipitation_sum?.[0] ?? null) ?? 0;
    const snowIn = cmToIn(row?.daily?.snowfall_sum?.[0] ?? null) ?? 0;
    const { score, highlight } = scoreWeatherActivity({
      weatherCode,
      tempF,
      gustMph,
      precipIn,
      snowIn,
    });
    const desc = describeWmoCode(weatherCode, isDay);

    return {
      id: target.id,
      lat: target.lat,
      lon: target.lon,
      tempF,
      tempMaxF,
      tempMinF,
      weatherCode,
      isDay,
      conditionLabel: desc.shortLabel,
      highlight,
      activityScore: score,
    };
  });
}
