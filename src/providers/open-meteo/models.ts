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

const numArraySchema = z.array(z.number().nullable()).optional();

const forecastPayloadSchema = z.object({
  timezone: z.string().optional(),
  hourly: z.object({
    time: z.array(z.string()),
    temperature_2m: numArraySchema,
    precipitation: numArraySchema,
    rain: numArraySchema,
    showers: numArraySchema,
    snowfall: numArraySchema,
    pressure_msl: numArraySchema,
    wind_gusts_10m: numArraySchema,
    cape: numArraySchema,
    temperature_850hPa: numArraySchema,
    freezing_level_height: numArraySchema,
  }),
});

export interface MultiModelFetchResult {
  readonly times: readonly string[];
  readonly models: readonly ModelSummaryRow[];
  readonly primarySeries: PrimaryAtmosphereSeries | null;
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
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
  // On multi-day responses, require finite values beyond 48h before reporting 72h/96h sums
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

type ParsedHourly = z.infer<typeof forecastPayloadSchema>["hourly"];

function buildPrimarySeries(
  spec: ModelSpec,
  hourly: ParsedHourly,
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

function buildOkModelRow(spec: ModelSpec, hourly: ParsedHourly, startIdx: number): ModelSummaryRow {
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

  const settled = await Promise.allSettled(
    MULTI_MODELS.map(async (spec) => {
      const vars = [
        "temperature_2m",
        "precipitation",
        "rain",
        "showers",
        "snowfall",
        "pressure_msl",
        "wind_gusts_10m",
        "cape",
      ];
      if (spec.supportsUpperAir) {
        vars.push("temperature_850hPa", "freezing_level_height");
      }

      const params = new URLSearchParams({
        latitude: String(lat),
        longitude: String(lon),
        hourly: vars.join(","),
        models: spec.id,
        timezone,
        forecast_days: String(forecastDays),
      });

      const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
      const raw = await fetchJson(`open-meteo:${spec.id}`, url, {
        timeoutMs: 8000,
      });
      const parsed = forecastPayloadSchema.parse(raw);
      return { spec, hourly: parsed.hourly };
    })
  );

  let times: string[] = [];
  const models: ModelSummaryRow[] = [];
  let primarySeries: PrimaryAtmosphereSeries | null = null;
  const preferredPrimaryOrder = [
    "gfs_seamless",
    "ecmwf_ifs025",
    "icon_seamless",
    "ncep_hrrr_conus",
  ];
  const primaryCandidates = new Map<string, PrimaryAtmosphereSeries>();

  settled.forEach((result, idx) => {
    const spec = MULTI_MODELS[idx]!;
    if (result.status === "rejected") {
      const errMsg = result.reason instanceof Error ? result.reason.message : "unavailable";
      degradedSources.push(`${spec.label} (${errMsg})`);
      models.push(makeDegradedModelRow(spec, errMsg));
      return;
    }

    const { hourly } = result.value;
    const startIdx = findCurrentHourIndex(hourly.time, { timezone, now: resolvedNow });
    const hasCoreData =
      hasAnyFiniteValue(hourly.temperature_2m, startIdx, 48) ||
      hasAnyFiniteValue(hourly.precipitation, startIdx, 48);

    if (!hasCoreData) {
      const errMsg = spec.conusOnly ? "Outside CONUS coverage" : "No valid forecast data";
      if (!spec.conusOnly) degradedSources.push(`${spec.label} (${errMsg})`);
      models.push(makeDegradedModelRow(spec, errMsg));
      return;
    }

    const candidateTimes = hourly.time.slice(startIdx, startIdx + MODEL_SLICE_HOURS);
    if (candidateTimes.length > times.length) times = candidateTimes;
    models.push(buildOkModelRow(spec, hourly, startIdx));

    if (spec.supportsUpperAir) {
      primaryCandidates.set(spec.id, buildPrimarySeries(spec, hourly, startIdx));
    }
  });

  if (models.every((m) => m.status === "degraded") && degradedSources.length === 0) {
    degradedSources.push("Multi-Model Guidance (no valid forecast data)");
  }

  for (const preferred of preferredPrimaryOrder) {
    const candidate = primaryCandidates.get(preferred);
    if (candidate) {
      primarySeries = candidate;
      break;
    }
  }

  return {
    times,
    models,
    primarySeries,
    degradedSources,
    fetchedAt,
  };
}
