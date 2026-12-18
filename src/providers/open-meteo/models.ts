import { z } from "zod";
import { fetchJson } from "@/providers/http";
import { findCurrentHourIndex } from "@/services/time-window";
import { cToF, cmToIn, kmhToMph, mmToIn, round } from "@/services/units";

export interface ModelSpec {
  readonly id: string;
  readonly label: string;
  readonly horizonHours: number;
  readonly supportsUpperAir: boolean;
}

export const MULTI_MODELS: readonly ModelSpec[] = [
  { id: "ncep_nbm_conus", label: "NBM", horizonHours: 72, supportsUpperAir: false },
  { id: "ncep_hrrr_conus", label: "HRRR", horizonHours: 48, supportsUpperAir: true },
  { id: "gfs_seamless", label: "GFS", horizonHours: 72, supportsUpperAir: true },
  { id: "ecmwf_ifs025", label: "ECMWF", horizonHours: 72, supportsUpperAir: true },
  { id: "icon_seamless", label: "ICON", horizonHours: 72, supportsUpperAir: true },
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

export interface ModelSummaryRow {
  readonly modelId: string;
  readonly label: string;
  readonly status: "ok" | "degraded";
  readonly error?: string;
  readonly qpf24hIn: number | null;
  readonly qpf48hIn: number | null;
  readonly snow24hIn: number | null;
  readonly snow48hIn: number | null;
  readonly minTemp24hF: number | null;
  readonly maxTemp24hF: number | null;
  readonly maxGust24hMph: number | null;
  readonly peakCape24hJKg: number | null;
  readonly hourlyPrecipIn: readonly (number | null)[];
  readonly hourlyTempF: readonly (number | null)[];
}

export interface PrimaryAtmosphereSeries {
  readonly sourceModel: string;
  readonly times: readonly string[];
  readonly temp2mC: readonly (number | null)[];
  readonly temp850C: readonly (number | null)[];
  readonly freezingLevelM: readonly (number | null)[];
  readonly precipMm: readonly (number | null)[];
  readonly rainMm: readonly (number | null)[];
  readonly showersMm: readonly (number | null)[];
  readonly snowfallCm: readonly (number | null)[];
  readonly pressureMslHpa: readonly (number | null)[];
  readonly capeJKg: readonly (number | null)[];
  readonly windGustsMph: readonly (number | null)[];
}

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
    if (v !== null && v !== undefined && !Number.isNaN(v)) {
      sum += v;
      hasAny = true;
    }
  }
  return hasAny ? sum : null;
}

function minMaxWindow(
  arr: readonly (number | null)[] | undefined,
  startIdx: number,
  hours: number
): { min: number | null; max: number | null } {
  if (!arr) return { min: null, max: null };
  const valid = arr
    .slice(startIdx, startIdx + hours)
    .filter((v): v is number => v !== null && v !== undefined && !Number.isNaN(v));
  if (valid.length === 0) return { min: null, max: null };
  return { min: Math.min(...valid), max: Math.max(...valid) };
}

export async function fetchOpenMeteoModels(
  lat: number,
  lon: number,
  timezone: string,
  forecastDays = 3,
  now?: Date
): Promise<MultiModelFetchResult> {
  const fetchedAt = (now ?? new Date()).toISOString();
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
  const preferredPrimaryOrder = ["gfs_seamless", "ecmwf_ifs025", "ncep_hrrr_conus"];
  const primaryCandidates = new Map<string, PrimaryAtmosphereSeries>();

  settled.forEach((result, idx) => {
    const spec = MULTI_MODELS[idx];
    if (result.status === "rejected") {
      const errMsg =
        result.reason instanceof Error ? result.reason.message : "unavailable";
      degradedSources.push(`${spec.label} (${errMsg})`);
      models.push({
        modelId: spec.id,
        label: spec.label,
        status: "degraded",
        error: errMsg,
        qpf24hIn: null,
        qpf48hIn: null,
        snow24hIn: null,
        snow48hIn: null,
        minTemp24hF: null,
        maxTemp24hF: null,
        maxGust24hMph: null,
        peakCape24hJKg: null,
        hourlyPrecipIn: [],
        hourlyTempF: [],
      });
      return;
    }

    const { hourly } = result.value;
    const startIdx = findCurrentHourIndex(hourly.time, { timezone, now });
    const forwardTimes = hourly.time.slice(startIdx, startIdx + 48);
    if (times.length === 0) times = forwardTimes;

    const temp24 = minMaxWindow(hourly.temperature_2m, startIdx, 24);
    const gust24 = minMaxWindow(hourly.wind_gusts_10m, startIdx, 24);
    const cape24 = minMaxWindow(hourly.cape, startIdx, 24);

    models.push({
      modelId: spec.id,
      label: spec.label,
      status: "ok",
      qpf24hIn: mmToIn(sumWindow(hourly.precipitation, startIdx, 24)),
      qpf48hIn: mmToIn(sumWindow(hourly.precipitation, startIdx, 48)),
      snow24hIn: cmToIn(sumWindow(hourly.snowfall, startIdx, 24)),
      snow48hIn: cmToIn(sumWindow(hourly.snowfall, startIdx, 48)),
      minTemp24hF: cToF(temp24.min),
      maxTemp24hF: cToF(temp24.max),
      maxGust24hMph: kmhToMph(gust24.max),
      peakCape24hJKg: cape24.max !== null ? Math.round(cape24.max) : null,
      hourlyPrecipIn: (hourly.precipitation ?? [])
        .slice(startIdx, startIdx + 48)
        .map((v) => mmToIn(v)),
      hourlyTempF: (hourly.temperature_2m ?? [])
        .slice(startIdx, startIdx + 48)
        .map((v) => cToF(v)),
    });

    if (spec.supportsUpperAir) {
      const sliceFromNow = <T,>(arr: readonly T[] | undefined): T[] =>
        (arr ?? []).slice(startIdx);
      primaryCandidates.set(spec.id, {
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
          v === null ? null : round(v, 1)
        ),
        capeJKg: sliceFromNow(hourly.cape),
        windGustsMph: sliceFromNow(hourly.wind_gusts_10m).map((v) => kmhToMph(v)),
      });
    }
  });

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
