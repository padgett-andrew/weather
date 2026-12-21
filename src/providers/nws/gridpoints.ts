import { z } from "zod";
import type {
  NwsGridpointDailySnow,
  NwsGridpointSnowBin,
  NwsGridpointSnowSummary,
} from "@/lib/types/weather";
import { fetchJson, getNwsUserAgent } from "@/providers/http";
import { round } from "@/services/domain/units";

const gridSeriesSchema = z
  .object({
    uom: z.string().optional(),
    values: z.array(
      z.object({
        validTime: z.string(),
        value: z.number().nullable(),
      })
    ),
  })
  .optional();

const nwsGridpointsSchema = z.object({
  properties: z.object({
    updateTime: z.string().nullable().optional(),
    snowfallAmount: gridSeriesSchema,
    iceAccumulation: gridSeriesSchema,
    quantitativePrecipitation: gridSeriesSchema,
  }),
});

interface ParsedIntervalValue {
  readonly startMs: number;
  readonly endMs: number;
  readonly inches: number | null;
}

const WINDOW_HOURS = 96;
const HOUR_MS = 3_600_000;
const ISO_DURATION_RE = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

export function parseNwsValidTimeInterval(
  validTime: string
): { startMs: number; endMs: number } | null {
  const slashIdx = validTime.indexOf("/");
  if (slashIdx <= 0) return null;
  const startStr = validTime.slice(0, slashIdx);
  const durStr = validTime.slice(slashIdx + 1);
  const startMs = Date.parse(startStr);
  if (!Number.isFinite(startMs)) return null;

  const match = ISO_DURATION_RE.exec(durStr);
  if (!match) return null;
  const days = match[1] ? Number(match[1]) : 0;
  const hours = match[2] ? Number(match[2]) : 0;
  const mins = match[3] ? Number(match[3]) : 0;
  const secs = match[4] ? Number(match[4]) : 0;
  const durationMs = (((days * 24 + hours) * 60 + mins) * 60 + secs) * 1000;
  if (!Number.isFinite(durationMs) || durationMs <= 0) return null;

  return { startMs, endMs: startMs + durationMs };
}

function toInches(value: number | null, uom: string | undefined): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const unit = (uom ?? "wmoUnit:mm").toLowerCase();
  if (unit.includes(":cm") || unit.endsWith("cm")) return value / 2.54;
  if (unit.includes(":m") && !unit.includes("mm") && !unit.includes("cm"))
    return value * 39.3700787;
  if (unit.includes(":in") || unit.endsWith("in")) return value;
  return value / 25.4;
}

function parseSeriesInWindow(
  series: z.infer<typeof gridSeriesSchema>,
  nowMs: number,
  windowEndMs: number
): ParsedIntervalValue[] {
  if (!series) return [];
  const out: ParsedIntervalValue[] = [];
  for (const item of series.values) {
    const iv = parseNwsValidTimeInterval(item.validTime);
    if (!iv) continue;
    if (iv.endMs <= nowMs || iv.startMs >= windowEndMs) continue;

    const clippedStart = Math.max(iv.startMs, nowMs);
    const clippedEnd = Math.min(iv.endMs, windowEndMs);
    const overlapRatio = (clippedEnd - clippedStart) / (iv.endMs - iv.startMs);
    const rawIn = toInches(item.value, series.uom);
    out.push({
      startMs: iv.startMs,
      endMs: iv.endMs,
      inches: rawIn === null ? null : rawIn * overlapRatio,
    });
  }
  return out;
}

function formatLocalDate(ms: number, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

function sumSeries(entries: readonly ParsedIntervalValue[], decimals: number): number | null {
  let sum = 0;
  let hasAny = false;
  for (const entry of entries) {
    if (entry.inches !== null && Number.isFinite(entry.inches)) {
      sum += entry.inches;
      hasAny = true;
    }
  }
  return hasAny ? round(sum, decimals) : null;
}

function accumulateDaily(
  entries: readonly ParsedIntervalValue[],
  nowMs: number,
  windowEndMs: number,
  timezone: string,
  target: Map<string, number>
): void {
  for (const entry of entries) {
    if (entry.inches === null || !Number.isFinite(entry.inches)) continue;
    const clippedStart = Math.max(entry.startMs, nowMs);
    const clippedEnd = Math.min(entry.endMs, windowEndMs);
    const spanMs = clippedEnd - clippedStart;
    if (spanMs <= 0) continue;

    const steps = Math.max(1, Math.min(24, Math.ceil(spanMs / HOUR_MS)));
    const stepMs = spanMs / steps;
    const perStep = entry.inches / steps;
    for (let i = 0; i < steps; i++) {
      const midMs = clippedStart + (i + 0.5) * stepMs;
      const dateKey = formatLocalDate(midMs, timezone);
      target.set(dateKey, (target.get(dateKey) ?? 0) + perStep);
    }
  }
}

function buildDailyTotals(
  snowEntries: readonly ParsedIntervalValue[],
  iceEntries: readonly ParsedIntervalValue[],
  qpfEntries: readonly ParsedIntervalValue[],
  nowMs: number,
  windowEndMs: number,
  timezone: string
): NwsGridpointDailySnow[] {
  const snowByDay = new Map<string, number>();
  const iceByDay = new Map<string, number>();
  const qpfByDay = new Map<string, number>();

  accumulateDaily(snowEntries, nowMs, windowEndMs, timezone, snowByDay);
  accumulateDaily(iceEntries, nowMs, windowEndMs, timezone, iceByDay);
  accumulateDaily(qpfEntries, nowMs, windowEndMs, timezone, qpfByDay);

  const dates = new Set<string>([...snowByDay.keys(), ...iceByDay.keys(), ...qpfByDay.keys()]);
  return [...dates].sort().map((date) => ({
    date,
    snowIn: snowByDay.has(date) ? round(snowByDay.get(date)!, 1) : null,
    iceIn: iceByDay.has(date) ? round(iceByDay.get(date)!, 2) : null,
    qpfIn: qpfByDay.has(date) ? round(qpfByDay.get(date)!, 2) : null,
  }));
}

function buildAlignedBins(
  snowEntries: readonly ParsedIntervalValue[],
  iceEntries: readonly ParsedIntervalValue[],
  qpfEntries: readonly ParsedIntervalValue[]
): NwsGridpointSnowBin[] {
  const map = new Map<
    string,
    {
      startMs: number;
      endMs: number;
      snowIn: number | null;
      iceIn: number | null;
      qpfIn: number | null;
    }
  >();

  const upsert = (e: ParsedIntervalValue) => {
    const key = `${e.startMs}:${e.endMs}`;
    let row = map.get(key);
    if (!row) {
      row = { startMs: e.startMs, endMs: e.endMs, snowIn: null, iceIn: null, qpfIn: null };
      map.set(key, row);
    }
    return row;
  };

  for (const e of snowEntries) {
    upsert(e).snowIn = e.inches === null ? null : round(e.inches, 2);
  }
  for (const e of iceEntries) {
    upsert(e).iceIn = e.inches === null ? null : round(e.inches, 2);
  }
  for (const e of qpfEntries) {
    upsert(e).qpfIn = e.inches === null ? null : round(e.inches, 2);
  }

  return [...map.values()]
    .sort((a, b) => a.startMs - b.startMs)
    .map((b) => ({
      startIso: new Date(b.startMs).toISOString(),
      endIso: new Date(b.endMs).toISOString(),
      snowIn: b.snowIn,
      iceIn: b.iceIn,
      qpfIn: b.qpfIn,
    }));
}

function findPeakSnowBin(bins: readonly NwsGridpointSnowBin[]): NwsGridpointSnowBin | null {
  let peakBin: NwsGridpointSnowBin | null = null;
  for (const b of bins) {
    if (b.snowIn !== null && b.snowIn > 0 && (!peakBin || b.snowIn > (peakBin.snowIn ?? 0))) {
      peakBin = b;
    }
  }
  return peakBin;
}

function computeImpliedSlr(
  bins: readonly NwsGridpointSnowBin[],
  totalSnow96hIn: number | null,
  totalQpf96hIn: number | null
): number | null {
  let snowBinSnow = 0;
  let snowBinQpf = 0;
  for (const b of bins) {
    if (b.snowIn === null || b.snowIn <= 0) continue;
    snowBinSnow += b.snowIn;
    if (b.qpfIn !== null && b.qpfIn > 0) snowBinQpf += b.qpfIn;
  }

  const useSnowBins = snowBinSnow >= 0.5 && snowBinQpf >= 0.05;
  const slrNum = useSnowBins ? snowBinSnow : (totalSnow96hIn ?? 0);
  const slrDen = useSnowBins ? snowBinQpf : (totalQpf96hIn ?? 0);
  if (slrNum < 0.5 || slrDen < 0.05) return null;
  const ratio = slrNum / slrDen;
  return ratio >= 3 && ratio <= 35 ? round(ratio, 1) : null;
}

export async function fetchNwsGridpointSnow(
  office: string,
  gridX: number,
  gridY: number,
  timezone: string,
  nowMs = Date.now()
): Promise<NwsGridpointSnowSummary> {
  const url = `https://api.weather.gov/gridpoints/${encodeURIComponent(office)}/${gridX},${gridY}`;
  const raw = await fetchJson(`nws:gridpoints:${office}`, url, {
    timeoutMs: 10_000,
    headers: {
      "User-Agent": getNwsUserAgent(),
      Accept: "application/geo+json, application/ld+json, application/json",
    },
  });

  const { properties: p } = nwsGridpointsSchema.parse(raw);
  const windowEndMs = nowMs + WINDOW_HOURS * HOUR_MS;

  const snowEntries = parseSeriesInWindow(p.snowfallAmount, nowMs, windowEndMs);
  const iceEntries = parseSeriesInWindow(p.iceAccumulation, nowMs, windowEndMs);
  const qpfEntries = parseSeriesInWindow(p.quantitativePrecipitation, nowMs, windowEndMs);

  const totalSnow96hIn = sumSeries(snowEntries, 1);
  const totalIce96hIn = sumSeries(iceEntries, 2);
  const totalQpf96hIn = sumSeries(qpfEntries, 2);

  const bins = buildAlignedBins(snowEntries, iceEntries, qpfEntries);
  const daily = buildDailyTotals(snowEntries, iceEntries, qpfEntries, nowMs, windowEndMs, timezone);
  const peakBin = findPeakSnowBin(bins);
  const impliedSlr = computeImpliedSlr(bins, totalSnow96hIn, totalQpf96hIn);
  const peakSnow = peakBin?.snowIn;

  return {
    office,
    gridX,
    gridY,
    updatedAt: p.updateTime ?? null,
    totalSnow96hIn,
    totalIce96hIn,
    totalQpf96hIn,
    impliedSlr,
    peakWindowStartIso: peakBin?.startIso ?? null,
    peakWindowEndIso: peakBin?.endIso ?? null,
    peakWindowSnowIn: peakSnow !== null && peakSnow !== undefined ? round(peakSnow, 1) : null,
    daily,
    bins,
  };
}
