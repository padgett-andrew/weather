import { z } from "zod";
import type { ModelSummaryRow, PrimaryAtmosphereSeries } from "@/lib/types/weather";
import { fetchJson } from "@/providers/http";
import { findCurrentHourIndex } from "@/services/domain/time-window";
import { cmToIn, cToF, kmhToMph, mmToIn, round } from "@/services/domain/units";

interface ModelSpec {
  readonly id: string;
  readonly label: string;
  readonly horizonHours: number;
  readonly supportsUpperAir: boolean;
  readonly conusOnly?: boolean;
}

const MODEL_SLICE_HOURS = 96;

const MULTI_MODELS: readonly ModelSpec[] = [
  {
    id: "ncep_nbm_conus",
    label: "NBM",
    horizonHours: 96,
    supportsUpperAir: false,
    conusOnly: true,
  },
  {
    id: "ncep_hrrr_conus",
    label: "HRRR",
    horizonHours: 48,
    supportsUpperAir: true,
    conusOnly: true,
  },
  { id: "gfs_seamless", label: "GFS", horizonHours: 96, supportsUpperAir: true },
  { id: "ecmwf_ifs025", label: "ECMWF", horizonHours: 96, supportsUpperAir: true },
  { id: "icon_seamless", label: "ICON", horizonHours: 96, supportsUpperAir: true },
];

const BASE_HOURLY_VARS = [
  "temperature_2m",
  "precipitation",
  "rain",
  "showers",
  "snowfall",
  "pressure_msl",
  "wind_gusts_10m",
  "cape",
] as const;

const UPPER_AIR_VARS = ["temperature_850hPa", "freezing_level_height"] as const;

const forecastPayloadSchema = z.object({
  timezone: z.string().optional(),
  hourly: z
    .object({
      time: z.array(z.string()),
    })
    .catchall(z.union([z.array(z.number().nullable()), z.array(z.string())])),
});

interface NormalizedHourly {
  readonly time: readonly string[];
  readonly temperature_2m?: readonly (number | null)[];
  readonly precipitation?: readonly (number | null)[];
  readonly rain?: readonly (number | null)[];
  readonly showers?: readonly (number | null)[];
  readonly snowfall?: readonly (number | null)[];
  readonly pressure_msl?: readonly (number | null)[];
  readonly wind_gusts_10m?: readonly (number | null)[];
  readonly cape?: readonly (number | null)[];
  readonly temperature_850hPa?: readonly (number | null)[];
  readonly freezing_level_height?: readonly (number | null)[];
}

export interface MultiModelFetchResult {
  readonly times: readonly string[];
  readonly models: readonly ModelSummaryRow[];
  readonly primarySeries: PrimaryAtmosphereSeries | null;
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

function isConusCoords(lat: number, lon: number): boolean {
  return lat >= 24 && lat <= 50 && lon >= -126 && lon <= -66;
}

function readNumSeries(
  rawHourly: Record<string, unknown>,
  field: string,
  modelId: string,
  allowUnsuffixed: boolean
): readonly (number | null)[] | undefined {
  const suffixed = rawHourly[`${field}_${modelId}`];
  if (Array.isArray(suffixed)) return suffixed as (number | null)[];
  if (allowUnsuffixed) {
    const plain = rawHourly[field];
    if (Array.isArray(plain)) return plain as (number | null)[];
  }
  return undefined;
}

function extractModelHourly(
  rawHourly: z.infer<typeof forecastPayloadSchema>["hourly"],
  modelId: string,
  batchedCount: number
): NormalizedHourly {
  const record = rawHourly as Record<string, unknown>;
  const hasAnySuffixed =
    Array.isArray(record[`temperature_2m_${modelId}`]) ||
    Array.isArray(record[`precipitation_${modelId}`]);
  // Fall back to unsuffixed fields for single-model responses or simplified mock fixtures
  const allowUnsuffixed = batchedCount === 1 || !hasAnySuffixed;

  return {
    time: rawHourly.time,
    temperature_2m: readNumSeries(record, "temperature_2m", modelId, allowUnsuffixed),
    precipitation: readNumSeries(record, "precipitation", modelId, allowUnsuffixed),
    rain: readNumSeries(record, "rain", modelId, allowUnsuffixed),
    showers: readNumSeries(record, "showers", modelId, allowUnsuffixed),
    snowfall: readNumSeries(record, "snowfall", modelId, allowUnsuffixed),
    pressure_msl: readNumSeries(record, "pressure_msl", modelId, allowUnsuffixed),
    wind_gusts_10m: readNumSeries(record, "wind_gusts_10m", modelId, allowUnsuffixed),
    cape: readNumSeries(record, "cape", modelId, allowUnsuffixed),
    temperature_850hPa: readNumSeries(record, "temperature_850hPa", modelId, allowUnsuffixed),
    freezing_level_height: readNumSeries(record, "freezing_level_height", modelId, allowUnsuffixed),
  };
}

function hasAnyFiniteValue(
  arr: readonly (number | null)[] | undefined,
  startIdx: number,
  hours: number
): boolean {
  if (!arr) return false;
  const end = Math.min(startIdx + hours, arr.length);
  for (let i = startIdx; i < end; i++) {
    const v = arr[i];
    if (typeof v === "number" && Number.isFinite(v)) return true;
  }
  return false;
}

function sumWindow(
  arr: readonly (number | null)[] | undefined,
  startIdx: number,
  hours: number
): number | null {
  if (!arr) return null;
  let sum = 0;
  let hasAny = false;
  const end = Math.min(startIdx + hours, arr.length);
  for (let i = startIdx; i < end; i++) {
    const v = arr[i];
    if (v !== null && v !== undefined && Number.isFinite(v)) {
      sum += v;
      hasAny = true;
    }
  }
  return hasAny ? sum : null;
}

function sumHorizonWindow(
  arr: readonly (number | null)[] | undefined,
  startIdx: number,
  hours: number,
  horizonHours: number
): number | null {
  if (!arr || horizonHours < hours) return null;
  if (
    hours > 48 &&
    arr.length > startIdx + 48 &&
    !hasAnyFiniteValue(arr, startIdx + 48, hours - 48)
  ) {
    return null;
  }
  return sumWindow(arr, startIdx, hours);
}

function minMaxWindow(
  arr: readonly (number | null)[] | undefined,
  startIdx: number,
  hours: number
): { min: number | null; max: number | null } {
  if (!arr) return { min: null, max: null };
  const valid = arr
    .slice(startIdx, startIdx + hours)
    .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
  if (valid.length === 0) return { min: null, max: null };
  return { min: Math.min(...valid), max: Math.max(...valid) };
}

function makeDegradedModelRow(spec: ModelSpec, error: string): ModelSummaryRow {
  return {
    modelId: spec.id,
    label: spec.label,
    status: "degraded",
    error,
    qpf24hIn: null,
    qpf48hIn: null,
    qpf72hIn: null,
    qpf96hIn: null,
    snow24hIn: null,
    snow48hIn: null,
    snow72hIn: null,
    snow96hIn: null,
    minTemp24hF: null,
    maxTemp24hF: null,
    maxGust24hMph: null,
    peakCape24hJKg: null,
    hourlyPrecipIn: [],
    hourlySnowIn: [],
    hourlyTempF: [],
  };
}

function buildPrimarySeries(
  spec: ModelSpec,
  hourly: NormalizedHourly,
  startIdx: number
): PrimaryAtmosphereSeries {
  const sliceFromNow = <T>(arr: readonly T[] | undefined): T[] => (arr ?? []).slice(startIdx);
  return {
    sourceModel: spec.label,
    times: sliceFromNow(hourly.time),
    temp2mC: sliceFromNow(hourly.temperature_2m),
    temp850C: sliceFromNow(hourly.temperature_850hPa),
    freezingLevelM: sliceFromNow(hourly.freezing_level_height),
    precipMm: sliceFromNow(hourly.precipitation),
    rainMm: sliceFromNow(hourly.rain),
    showersMm: sliceFromNow(hourly.showers),
    snowfallCm: sliceFromNow(hourly.snowfall),
    pressureMslHpa: sliceFromNow(hourly.pressure_msl).map((v) =>
      v === null || !Number.isFinite(v) ? null : round(v, 1)
    ),
    capeJKg: sliceFromNow(hourly.cape),
    windGustsMph: sliceFromNow(hourly.wind_gusts_10m).map((v) => kmhToMph(v)),
  };
}

function buildOkModelRow(
  spec: ModelSpec,
  hourly: NormalizedHourly,
  startIdx: number
): ModelSummaryRow {
  const temp24 = minMaxWindow(hourly.temperature_2m, startIdx, 24);
  const gust24 = minMaxWindow(hourly.wind_gusts_10m, startIdx, 24);
  const cape24 = minMaxWindow(hourly.cape, startIdx, 24);
  const sliceBounded = <T>(
    arr: readonly (number | null)[] | undefined,
    convert: (v: number | null) => T
  ): (T | null)[] =>
    (arr ?? [])
      .slice(startIdx, startIdx + MODEL_SLICE_HOURS)
      .map((v, i) => (i < spec.horizonHours ? convert(v) : null));

  return {
    modelId: spec.id,
    label: spec.label,
    status: "ok",
    qpf24hIn: mmToIn(sumWindow(hourly.precipitation, startIdx, 24)),
    qpf48hIn: mmToIn(sumWindow(hourly.precipitation, startIdx, 48)),
    qpf72hIn: mmToIn(sumHorizonWindow(hourly.precipitation, startIdx, 72, spec.horizonHours)),
    qpf96hIn: mmToIn(sumHorizonWindow(hourly.precipitation, startIdx, 96, spec.horizonHours)),
    snow24hIn: cmToIn(sumWindow(hourly.snowfall, startIdx, 24)),
    snow48hIn: cmToIn(sumWindow(hourly.snowfall, startIdx, 48)),
    snow72hIn: cmToIn(sumHorizonWindow(hourly.snowfall, startIdx, 72, spec.horizonHours)),
    snow96hIn: cmToIn(sumHorizonWindow(hourly.snowfall, startIdx, 96, spec.horizonHours)),
    minTemp24hF: cToF(temp24.min),
    maxTemp24hF: cToF(temp24.max),
    maxGust24hMph: kmhToMph(gust24.max),
    peakCape24hJKg: cape24.max !== null ? Math.round(cape24.max) : null,
    hourlyPrecipIn: sliceBounded(hourly.precipitation, mmToIn),
    hourlySnowIn: sliceBounded(hourly.snowfall, cmToIn),
    hourlyTempF: sliceBounded(hourly.temperature_2m, cToF),
  };
}

async function fetchModelBatch(params: {
  readonly specs: readonly ModelSpec[];
  readonly includeUpperAir: boolean;
  readonly lat: number;
  readonly lon: number;
  readonly timezone: string;
  readonly forecastDays: number;
}): Promise<Map<string, NormalizedHourly>> {
  const vars: string[] = [...BASE_HOURLY_VARS];
  if (params.includeUpperAir) vars.push(...UPPER_AIR_VARS);

  const query = new URLSearchParams({
    latitude: String(params.lat),
    longitude: String(params.lon),
    hourly: vars.join(","),
    models: params.specs.map((s) => s.id).join(","),
    timezone: params.timezone,
    forecast_days: String(params.forecastDays),
  });
  const tag = params.includeUpperAir ? "open-meteo:upper-air-batch" : "open-meteo:surface-batch";
  const url = `https://api.open-meteo.com/v1/forecast?${query.toString()}`;
  const raw = await fetchJson(tag, url, { timeoutMs: 8500 });
  const parsed = forecastPayloadSchema.parse(raw);

  const byId = new Map<string, NormalizedHourly>();
  for (const spec of params.specs) {
    byId.set(spec.id, extractModelHourly(parsed.hourly, spec.id, params.specs.length));
  }
  return byId;
}

function resolveModelEntry(params: {
  readonly spec: ModelSpec;
  readonly inConus: boolean;
  readonly hourlyByModel: ReadonlyMap<string, NormalizedHourly>;
  readonly batchErrors: ReadonlyMap<string, string>;
  readonly timezone: string;
  readonly now: Date;
}): {
  readonly row: ModelSummaryRow;
  readonly times?: string[];
  readonly primary?: PrimaryAtmosphereSeries;
  readonly degraded?: string;
} {
  const { spec, inConus, hourlyByModel, batchErrors, timezone, now } = params;
  if (spec.conusOnly && !inConus) {
    return { row: makeDegradedModelRow(spec, "Outside CONUS coverage") };
  }
  const batchErr = batchErrors.get(spec.id);
  if (batchErr) {
    return { row: makeDegradedModelRow(spec, batchErr), degraded: `${spec.label} (${batchErr})` };
  }
  const hourly = hourlyByModel.get(spec.id);
  if (!hourly) {
    return {
      row: makeDegradedModelRow(spec, "unavailable"),
      degraded: `${spec.label} (unavailable)`,
    };
  }
  const startIdx = findCurrentHourIndex(hourly.time, { timezone, now });
  const hasCoreData =
    hasAnyFiniteValue(hourly.temperature_2m, startIdx, 48) ||
    hasAnyFiniteValue(hourly.precipitation, startIdx, 48);
  if (!hasCoreData) {
    const errMsg = spec.conusOnly ? "Outside CONUS coverage" : "No valid forecast data";
    return {
      row: makeDegradedModelRow(spec, errMsg),
      degraded: spec.conusOnly ? undefined : `${spec.label} (${errMsg})`,
    };
  }
  return {
    row: buildOkModelRow(spec, hourly, startIdx),
    times: hourly.time.slice(startIdx, startIdx + MODEL_SLICE_HOURS),
    primary: spec.supportsUpperAir ? buildPrimarySeries(spec, hourly, startIdx) : undefined,
  };
}

/**
 * Fetches deterministic multi-model guidance using Open-Meteo's comma-separated
 * `models=` batching: 2 calls inside CONUS (surface NBM + batched upper-air
 * HRRR/GFS/ECMWF/ICON) and 1 call outside CONUS (GFS/ECMWF/ICON), cutting
 * upstream fan-out by 60–80% while preserving per-model status & fallbacks.
 */
export async function fetchOpenMeteoModels(
  lat: number,
  lon: number,
  timezone: string,
  forecastDays = 5,
  now?: Date
): Promise<MultiModelFetchResult> {
  const resolvedNow = now ?? new Date();
  const fetchedAt = resolvedNow.toISOString();
  const degradedSources: string[] = [];
  const inConus = isConusCoords(lat, lon);

  const surfaceSpecs = MULTI_MODELS.filter((s) => !s.supportsUpperAir && (!s.conusOnly || inConus));
  const upperAirSpecs = MULTI_MODELS.filter((s) => s.supportsUpperAir && (!s.conusOnly || inConus));
  const batchGroups = [
    { specs: surfaceSpecs, includeUpperAir: false },
    { specs: upperAirSpecs, includeUpperAir: true },
  ].filter((g) => g.specs.length > 0);

  const settled = await Promise.allSettled(
    batchGroups.map((g) => fetchModelBatch({ ...g, lat, lon, timezone, forecastDays }))
  );
  const hourlyByModel = new Map<string, NormalizedHourly>();
  const batchErrors = new Map<string, string>();

  settled.forEach((result, idx) => {
    const specs = batchGroups[idx]!.specs;
    if (result.status === "fulfilled") {
      for (const [id, data] of result.value.entries()) hourlyByModel.set(id, data);
    } else {
      const errMsg = result.reason instanceof Error ? result.reason.message : "unavailable";
      for (const spec of specs) batchErrors.set(spec.id, errMsg);
    }
  });

  let times: string[] = [];
  const models: ModelSummaryRow[] = [];
  const primaryCandidates = new Map<string, PrimaryAtmosphereSeries>();

  for (const spec of MULTI_MODELS) {
    const entry = resolveModelEntry({
      spec,
      inConus,
      hourlyByModel,
      batchErrors,
      timezone,
      now: resolvedNow,
    });
    models.push(entry.row);
    if (entry.degraded) degradedSources.push(entry.degraded);
    if (entry.times && entry.times.length > times.length) times = entry.times;
    if (entry.primary) primaryCandidates.set(spec.id, entry.primary);
  }

  if (models.every((m) => m.status === "degraded") && degradedSources.length === 0) {
    degradedSources.push("Multi-Model Guidance (no valid forecast data)");
  }

  const preferredPrimaryOrder = [
    "gfs_seamless",
    "ecmwf_ifs025",
    "icon_seamless",
    "ncep_hrrr_conus",
  ];
  const primarySeries =
    preferredPrimaryOrder.map((id) => primaryCandidates.get(id)).find(Boolean) ?? null;

  return { times, models, primarySeries, degradedSources, fetchedAt };
}
