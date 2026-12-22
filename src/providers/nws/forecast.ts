import { z } from "zod";
import type {
  DailyForecastPoint,
  HourlyForecastPoint,
  NwsGridpointSnowSummary,
} from "@/lib/types/weather";
import { fetchJson, getNwsUserAgent } from "@/providers/http";
import { cToF, round } from "@/services/domain/units";

const quantitySchema = z
  .object({
    value: z.number().nullable().optional(),
    unitCode: z.string().optional(),
  })
  .nullable()
  .optional();

const nwsPeriodSchema = z.object({
  startTime: z.string(),
  endTime: z.string().optional(),
  isDaytime: z.boolean().optional(),
  temperature: z.number().nullable().optional(),
  temperatureUnit: z.string().optional(),
  probabilityOfPrecipitation: quantitySchema,
  dewpoint: quantitySchema,
  relativeHumidity: quantitySchema,
  windSpeed: z.string().nullable().optional(),
  windDirection: z.string().nullable().optional(),
  shortForecast: z.string().nullable().optional(),
});

const nwsForecastResponseSchema = z.object({
  properties: z.object({
    periods: z.array(nwsPeriodSchema),
  }),
});

const nwsPointsGridSchema = z.object({
  properties: z.object({
    gridId: z.string().min(2).max(5),
    gridX: z.number().int().min(0),
    gridY: z.number().int().min(0),
  }),
});

type NwsPeriod = z.infer<typeof nwsPeriodSchema>;

export interface NwsForecastGrid {
  readonly office: string;
  readonly gridX: number;
  readonly gridY: number;
}

export interface NwsFallbackForecastResult {
  readonly sourceModel: string;
  readonly timezone: string;
  readonly daily: readonly DailyForecastPoint[];
  readonly hourly: readonly HourlyForecastPoint[];
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

const COMPASS_DEGREES: Readonly<Record<string, number>> = {
  N: 0,
  NNE: 23,
  NE: 45,
  ENE: 68,
  E: 90,
  ESE: 113,
  SE: 135,
  SSE: 158,
  S: 180,
  SSW: 203,
  SW: 225,
  WSW: 248,
  W: 270,
  WNW: 293,
  NW: 315,
  NNW: 338,
};

function nwsHeaders(): Record<string, string> {
  return {
    "User-Agent": getNwsUserAgent(),
    Accept: "application/geo+json, application/ld+json, application/json",
  };
}

function parseNwsTempF(temp: number | null | undefined, unit: string | undefined): number | null {
  if (temp === null || temp === undefined || !Number.isFinite(temp)) return null;
  if (unit?.toUpperCase() === "C") return cToF(temp);
  return round(temp, 1);
}

function parseNwsDewpointF(
  q: { value?: number | null; unitCode?: string } | null | undefined
): number | null {
  const val = q?.value;
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  const unit = q?.unitCode?.toLowerCase() ?? "";
  if (unit.includes("degf")) return round(val, 1);
  return cToF(val);
}

function parseNwsPercent(q: { value?: number | null } | null | undefined): number | null {
  const val = q?.value;
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  return Math.max(0, Math.min(100, Math.round(val)));
}

function parseNwsWindMph(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const matches = raw.match(/\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0) return null;
  const nums = matches.map(Number).filter(Number.isFinite);
  if (nums.length === 0) return null;
  return round(Math.max(...nums), 1);
}

function parseCompassDeg(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const deg = COMPASS_DEGREES[raw.trim().toUpperCase()];
  return deg === undefined ? null : deg;
}

const NWS_TEXT_WMO_RULES: readonly (readonly [RegExp, number])[] = [
  [/thunder|t-storm/i, 95],
  [/freezing (?:rain|drizzle)/i, 66],
  [/sleet|ice pellet/i, 77],
  [/blizzard|heavy snow/i, 75],
  [/light snow|flurr/i, 71],
  [/snow/i, 73],
  [/drizzle/i, 51],
  [/heavy rain/i, 65],
  [/shower/i, 80],
  [/light rain/i, 61],
  [/rain/i, 63],
  [/fog|mist|haze/i, 45],
  [/partly (?:cloudy|sunny)/i, 2],
  [/overcast|cloudy/i, 3],
  [/mostly (?:sunny|clear)/i, 1],
  [/sunny|clear|fair/i, 0],
];

export function inferWmoCodeFromNwsText(text: string | null | undefined): number | null {
  if (!text) return null;
  for (const [pattern, code] of NWS_TEXT_WMO_RULES) {
    if (pattern.test(text)) return code;
  }
  return null;
}

function formatLocalIsoHour(iso: string, timezone: string): string | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date(ms));
    const map = new Map(parts.map((p) => [p.type, p.value]));
    const y = map.get("year");
    const m = map.get("month");
    const d = map.get("day");
    const rawH = map.get("hour");
    const min = map.get("minute") ?? "00";
    if (!y || !m || !d || !rawH) return null;
    const h = rawH === "24" ? "00" : rawH;
    return `${y}-${m}-${d}T${h}:${min}`;
  } catch {
    return iso.slice(0, 16);
  }
}

function normalizeNwsHourly(
  periods: readonly NwsPeriod[],
  timezone: string,
  maxHours: number
): HourlyForecastPoint[] {
  const hourly: HourlyForecastPoint[] = [];
  for (const p of periods) {
    if (hourly.length >= maxHours) break;
    const validTime = formatLocalIsoHour(p.startTime, timezone);
    if (!validTime) continue;
    hourly.push({
      validTime,
      date: validTime.slice(0, 10),
      tempF: parseNwsTempF(p.temperature, p.temperatureUnit),
      feelsLikeF: null,
      dewpointF: parseNwsDewpointF(p.dewpoint),
      humidityPct: parseNwsPercent(p.relativeHumidity),
      precipProbPct: parseNwsPercent(p.probabilityOfPrecipitation),
      precipIn: null,
      snowfallIn: null,
      weatherCode: inferWmoCodeFromNwsText(p.shortForecast),
      cloudCoverPct: null,
      windMph: parseNwsWindMph(p.windSpeed),
      windGustMph: null,
      windDirDeg: parseCompassDeg(p.windDirection),
      isDay: p.isDaytime ?? true,
    });
  }
  return hourly;
}

interface DayBucket {
  dayPeriod: NwsPeriod | null;
  nightPeriod: NwsPeriod | null;
  temps: number[];
  pops: number[];
  winds: number[];
  windDir: number | null;
}

function upsertDayBucket(buckets: Map<string, DayBucket>, date: string): DayBucket {
  let b = buckets.get(date);
  if (!b) {
    b = { dayPeriod: null, nightPeriod: null, temps: [], pops: [], winds: [], windDir: null };
    buckets.set(date, b);
  }
  return b;
}

function recordPeriodInBucket(bucket: DayBucket, p: NwsPeriod): void {
  if (p.isDaytime === false) {
    bucket.nightPeriod ??= p;
  } else {
    bucket.dayPeriod ??= p;
  }
  const tempF = parseNwsTempF(p.temperature, p.temperatureUnit);
  if (tempF !== null) bucket.temps.push(tempF);
  const pop = parseNwsPercent(p.probabilityOfPrecipitation);
  if (pop !== null) bucket.pops.push(pop);
  const wind = parseNwsWindMph(p.windSpeed);
  if (wind !== null) bucket.winds.push(wind);
  const dir = parseCompassDeg(p.windDirection);
  if (dir !== null && (bucket.windDir === null || p.isDaytime !== false)) {
    bucket.windDir = dir;
  }
}

function mergeHourlyIntoBuckets(
  buckets: Map<string, DayBucket>,
  hourly: readonly HourlyForecastPoint[]
): void {
  for (const h of hourly) {
    const bucket = buckets.get(h.date);
    if (!bucket) continue;
    if (h.tempF !== null) bucket.temps.push(h.tempF);
    if (h.precipProbPct !== null) bucket.pops.push(h.precipProbPct);
    if (h.windMph !== null) bucket.winds.push(h.windMph);
  }
}

function buildDailyPoint(
  date: string,
  b: DayBucket,
  snowDay: { readonly qpfIn: number | null; readonly snowIn: number | null } | undefined
): DailyForecastPoint {
  const dayTemp = b.dayPeriod
    ? parseNwsTempF(b.dayPeriod.temperature, b.dayPeriod.temperatureUnit)
    : null;
  const nightTemp = b.nightPeriod
    ? parseNwsTempF(b.nightPeriod.temperature, b.nightPeriod.temperatureUnit)
    : null;
  const repPeriod = b.dayPeriod ?? b.nightPeriod;
  return {
    date,
    weatherCode: inferWmoCodeFromNwsText(repPeriod?.shortForecast),
    tempMaxF: b.temps.length > 0 ? round(Math.max(...b.temps), 1) : (dayTemp ?? nightTemp),
    tempMinF: b.temps.length > 0 ? round(Math.min(...b.temps), 1) : (nightTemp ?? dayTemp),
    feelsLikeMaxF: null,
    feelsLikeMinF: null,
    precipProbMaxPct: b.pops.length > 0 ? Math.max(...b.pops) : null,
    precipSumIn: snowDay?.qpfIn ?? null,
    snowfallSumIn: snowDay?.snowIn ?? null,
    windMaxMph: b.winds.length > 0 ? round(Math.max(...b.winds), 1) : null,
    windGustMaxMph: null,
    windDirDominantDeg: b.windDir,
    uvIndexMax: null,
    cloudCoverMeanPct: null,
    sunrise: null,
    sunset: null,
  };
}

function normalizeNwsDaily(
  periods: readonly NwsPeriod[],
  hourly: readonly HourlyForecastPoint[],
  timezone: string,
  maxDays: number,
  nwsSnow: NwsGridpointSnowSummary | null
): DailyForecastPoint[] {
  const buckets = new Map<string, DayBucket>();
  for (const p of periods) {
    const localTime = formatLocalIsoHour(p.startTime, timezone);
    if (localTime) recordPeriodInBucket(upsertDayBucket(buckets, localTime.slice(0, 10)), p);
  }
  mergeHourlyIntoBuckets(buckets, hourly);
  const snowByDate = new Map((nwsSnow?.daily ?? []).map((d) => [d.date, d]));
  return [...buckets.keys()]
    .sort()
    .slice(0, maxDays)
    .map((date) => buildDailyPoint(date, buckets.get(date)!, snowByDate.get(date)));
}

async function resolveGridFromPoints(lat: number, lon: number): Promise<NwsForecastGrid | null> {
  try {
    const url = `https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`;
    const raw = await fetchJson("nws:points-fallback", url, {
      timeoutMs: 6000,
      retries: 0,
      headers: nwsHeaders(),
    });
    const parsed = nwsPointsGridSchema.parse(raw);
    return {
      office: parsed.properties.gridId.toUpperCase(),
      gridX: parsed.properties.gridX,
      gridY: parsed.properties.gridY,
    };
  } catch {
    return null;
  }
}

export async function fetchNwsFallbackForecast(opts: {
  readonly lat: number;
  readonly lon: number;
  readonly timezone: string;
  readonly days: number;
  readonly grid: NwsForecastGrid | null;
  readonly nwsSnow: NwsGridpointSnowSummary | null;
}): Promise<NwsFallbackForecastResult | null> {
  const grid = opts.grid ?? (await resolveGridFromPoints(opts.lat, opts.lon));
  if (!grid) return null;

  const base = `https://api.weather.gov/gridpoints/${encodeURIComponent(grid.office)}/${grid.gridX},${grid.gridY}`;
  const headers = nwsHeaders();

  const [dailyRes, hourlyRes] = await Promise.allSettled([
    fetchJson(`nws:forecast:${grid.office}`, `${base}/forecast`, {
      timeoutMs: 7000,
      retries: 0,
      headers,
    }),
    fetchJson(`nws:forecast-hourly:${grid.office}`, `${base}/forecast/hourly`, {
      timeoutMs: 7000,
      retries: 0,
      headers,
    }),
  ]);

  const dailyPeriods =
    dailyRes.status === "fulfilled"
      ? (nwsForecastResponseSchema.safeParse(dailyRes.value).data?.properties.periods ?? [])
      : [];
  const hourlyPeriods =
    hourlyRes.status === "fulfilled"
      ? (nwsForecastResponseSchema.safeParse(hourlyRes.value).data?.properties.periods ?? [])
      : [];

  if (dailyPeriods.length === 0 && hourlyPeriods.length === 0) return null;

  const clampedDays = Math.max(1, Math.min(10, Math.round(opts.days)));
  const hourly = normalizeNwsHourly(hourlyPeriods, opts.timezone, clampedDays * 24);
  const daily = normalizeNwsDaily(
    dailyPeriods.length > 0 ? dailyPeriods : hourlyPeriods,
    hourly,
    opts.timezone,
    clampedDays,
    opts.nwsSnow
  );

  if (daily.length === 0) return null;

  return {
    sourceModel: "NWS Forecast",
    timezone: opts.timezone,
    daily,
    hourly,
    degradedSources: [],
    fetchedAt: new Date().toISOString(),
  };
}
