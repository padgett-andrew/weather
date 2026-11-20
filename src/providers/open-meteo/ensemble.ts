import { z } from "zod";
import { fetchJson } from "@/providers/http";
import type { EnsembleMemberSeries } from "@/services/ensemble-stats";

export const ENSEMBLE_MODELS = [
  { id: "gfs_seamless", label: "GEFS (NOAA)" },
  { id: "ecmwf_ifs025", label: "ECMWF ENS" },
  { id: "icon_seamless", label: "ICON ENS" },
] as const;

export type EnsembleModelId = (typeof ENSEMBLE_MODELS)[number]["id"];

const openMeteoEnsembleSchema = z.object({
  timezone: z.string().optional(),
  hourly: z
    .object({
      time: z.array(z.string()),
    })
    .passthrough(),
});

export interface EnsembleFetchResult {
  readonly times: readonly string[];
  readonly members: readonly EnsembleMemberSeries[];
  readonly modelCounts: Record<string, number>;
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

/**
 * Extracts per-member precipitation & snowfall arrays from an Open-Meteo
 * Ensemble API hourly payload (handles both `precipitation_member01` keys
 * and control-run `precipitation` keys).
 */
export function parseOpenMeteoEnsemblePayload(
  modelId: string,
  raw: unknown
): { times: string[]; members: EnsembleMemberSeries[] } {
  const parsed = openMeteoEnsembleSchema.parse(raw);
  const hourly = parsed.hourly as Record<string, unknown>;
  const times = parsed.hourly.time;

  const precipKeys = Object.keys(hourly).filter(
    (k) => k === "precipitation" || k.startsWith("precipitation_member")
  );

  const members: EnsembleMemberSeries[] = precipKeys.map((pKey) => {
    const suffix = pKey === "precipitation" ? "_control" : pKey.slice("precipitation".length);
    const snowKey =
      pKey === "precipitation" ? "snowfall" : `snowfall${suffix}`;

    const rawPrecip = Array.isArray(hourly[pKey]) ? hourly[pKey] : [];
    const rawSnow = Array.isArray(hourly[snowKey]) ? hourly[snowKey] : [];

    const toNullableNumbers = (arr: unknown[]): (number | null)[] =>
      times.map((_, idx) => {
        const val = arr[idx];
        return typeof val === "number" && !Number.isNaN(val) ? val : null;
      });

    return {
      memberId: `${modelId}${suffix}`,
      model: modelId,
      precipMm: toNullableNumbers(rawPrecip),
      snowfallCm: toNullableNumbers(rawSnow),
    };
  });

  return { times, members };
}

export async function fetchOpenMeteoEnsembles(
  lat: number,
  lon: number,
  timezone: string,
  forecastDays = 4
): Promise<EnsembleFetchResult> {
  const fetchedAt = new Date().toISOString();
  const degradedSources: string[] = [];
  const modelCounts: Record<string, number> = {};

  const results = await Promise.allSettled(
    ENSEMBLE_MODELS.map(async (model) => {
      const params = new URLSearchParams({
        latitude: String(lat),
        longitude: String(lon),
        hourly: "precipitation,snowfall",
        models: model.id,
        timezone,
        forecast_days: String(forecastDays),
      });
      const url = `https://ensemble-api.open-meteo.com/v1/ensemble?${params.toString()}`;
      const raw = await fetchJson(`open-meteo:${model.id}`, url, {
        timeoutMs: 9000,
      });
      return {
        modelId: model.id,
        ...parseOpenMeteoEnsemblePayload(model.id, raw),
      };
    })
  );

  let times: string[] = [];
  const members: EnsembleMemberSeries[] = [];

  results.forEach((result, idx) => {
    const model = ENSEMBLE_MODELS[idx];
    if (result.status === "fulfilled") {
      if (times.length === 0 && result.value.times.length > 0) {
        times = result.value.times;
      }
      members.push(...result.value.members);
      modelCounts[model.id] = result.value.members.length;
    } else {
      modelCounts[model.id] = 0;
      degradedSources.push(`${model.label} (${result.reason instanceof Error ? result.reason.message : "unavailable"})`);
    }
  });

  return {
    times,
    members,
    modelCounts,
    degradedSources,
    fetchedAt,
  };
}
