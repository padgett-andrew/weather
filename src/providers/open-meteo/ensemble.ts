import { z } from "zod";
import type { EnsembleMemberSeries } from "@/lib/types/weather";
import { fetchJson } from "@/providers/http";

const ENSEMBLE_MODELS = [
  { id: "gfs_seamless", label: "GEFS (NOAA)" },
  { id: "ecmwf_ifs025", label: "ECMWF ENS" },
  { id: "icon_seamless", label: "ICON ENS" },
] as const;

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
    const snowKey = pKey === "precipitation" ? "snowfall" : `snowfall${suffix}`;

    const rawPrecip = Array.isArray(hourly[pKey]) ? hourly[pKey] : [];
    const rawSnow = Array.isArray(hourly[snowKey]) ? hourly[snowKey] : [];

    const toNullableNumbers = (arr: unknown[]): (number | null)[] =>
      times.map((_, idx) => {
        const val = arr[idx];
        return typeof val === "number" && Number.isFinite(val) ? val : null;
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

function alignMembersToCanonicalTimes(
  canonicalTimes: readonly string[],
  modelTimes: readonly string[],
  modelMembers: readonly EnsembleMemberSeries[]
): EnsembleMemberSeries[] {
  const exactMatch =
    canonicalTimes.length === modelTimes.length &&
    canonicalTimes.every((t, idx) => modelTimes[idx] === t);
  if (exactMatch) {
    return [...modelMembers];
  }

  // Handle repeated timestamps (e.g. DST fall-back) by preserving occurrence order per key
  const indicesByTime = new Map<string, number[]>();
  modelTimes.forEach((t, idx) => {
    const bucket = indicesByTime.get(t);
    if (bucket) bucket.push(idx);
    else indicesByTime.set(t, [idx]);
  });

  const seenCount = new Map<string, number>();
  const indexMap = canonicalTimes.map((t) => {
    const occ = seenCount.get(t) ?? 0;
    seenCount.set(t, occ + 1);
    const bucket = indicesByTime.get(t);
    return bucket && occ < bucket.length ? bucket[occ]! : -1;
  });

  return modelMembers.map((member) => ({
    ...member,
    precipMm: indexMap.map((srcIdx) => (srcIdx >= 0 ? (member.precipMm[srcIdx] ?? null) : null)),
    snowfallCm: indexMap.map((srcIdx) =>
      srcIdx >= 0 ? (member.snowfallCm[srcIdx] ?? null) : null
    ),
  }));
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
    const model = ENSEMBLE_MODELS[idx]!;
    if (result.status === "fulfilled") {
      if (times.length === 0 && result.value.times.length > 0) {
        times = result.value.times;
      }
      const aligned =
        times.length > 0
          ? alignMembersToCanonicalTimes(times, result.value.times, result.value.members)
          : result.value.members;
      members.push(...aligned);
      modelCounts[model.id] = aligned.length;
    } else {
      modelCounts[model.id] = 0;
      degradedSources.push(
        `${model.label} (${result.reason instanceof Error ? result.reason.message : "unavailable"})`
      );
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
