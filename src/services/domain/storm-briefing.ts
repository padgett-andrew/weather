import type {
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  WinterMapApiResponse,
} from "@/lib/types/dashboard";
import type {
  ActiveAlert,
  HourlyForecastPoint,
  ModelSummaryRow,
  UpcomingStormBriefing,
  WinterRealitySummary,
} from "@/lib/types/weather";
import {
  buildExceedanceText,
  buildHeadline,
  buildImpactsText,
  buildUncertaintyText,
  capitalize,
  finiteNums,
  formatNwsOfficialText,
  formatSnowRangeText,
  type StormMetrics,
} from "./storm-briefing-copy";
import { round } from "./units";

export interface StormBriefingInput {
  readonly alerts?: readonly ActiveAlert[];
  readonly forecast: ForecastApiResponse | null;
  readonly ensemble: EnsembleApiResponse | null;
  readonly models: ModelsApiResponse | null;
  readonly winterMap?: WinterMapApiResponse | null;
  readonly timezone?: string;
  readonly nowMs?: number;
}

interface LocalDateParts {
  readonly date: string;
  readonly weekday: string;
  readonly hour: number;
}

interface TimingAnalysis {
  readonly peakDayLabel: string | null;
  readonly peakDayDate: string | null;
  readonly timingSummary: string;
  readonly beyond48h: boolean;
}

const WINTER_ALERT_RE = /winter|snow|blizzard|ice storm|freezing rain|sleet/i;
const WARNING_ALERT_RE = /winter storm warning|blizzard warning|ice storm warning/i;
const WATCH_ALERT_RE = /winter storm watch|blizzard watch|ice storm watch/i;

const partOfDay = (h: number): string =>
  h < 5 ? "early" : h < 12 ? "morning" : h < 17 ? "afternoon" : h < 21 ? "evening" : "night";

function formatLocalDateParts(ms: number, timeZone: string): LocalDateParts | null {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "long",
      hour: "2-digit",
      hourCycle: "h23",
      timeZone,
    }).formatToParts(new Date(ms));
    const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value;
    const y = get("year");
    const mo = get("month");
    const d = get("day");
    const weekday = get("weekday");
    const hr = get("hour");
    if (!y || !mo || !d || !weekday || !hr) return null;
    return { date: `${y}-${mo}-${d}`, weekday, hour: Number(hr) % 24 };
  } catch {
    return null;
  }
}

function getLocalParts(iso: string, timeZone: string): LocalDateParts | null {
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(iso)) {
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? formatLocalDateParts(ms, timeZone) : null;
  }
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}))?/);
  if (!m) return null;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  return {
    date: `${m[1]}-${m[2]}-${m[3]}`,
    weekday: dt.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }),
    hour: m[4] ? Number(m[4]) : 12,
  };
}

function formatDayPart(start: LocalDateParts, end: LocalDateParts | null = null): string {
  const sPod = partOfDay(start.hour);
  const startLabel = sPod === "early" ? `early ${start.weekday}` : `${start.weekday} ${sPod}`;
  if (!end) return startLabel;

  const ePod = partOfDay(end.hour);
  if (start.weekday === end.weekday) {
    if (sPod === ePod) return startLabel;
    if (sPod === "early") return `early ${start.weekday} into ${ePod}`;
    return `${start.weekday} ${sPod}–${ePod}`;
  }
  if (end.hour === 0) {
    return sPod === "night" ? `${start.weekday} night` : `${start.weekday} ${sPod}–night`;
  }
  const endLabel = ePod === "early" ? `early ${end.weekday}` : `${end.weekday} ${ePod}`;
  return `${startLabel} into ${endLabel}`;
}

function formatIsoPhrase(iso: string, tz: string): string | null {
  const p = getLocalParts(iso, tz);
  return p ? formatDayPart(p) : null;
}

function isLocalTimeBeyond36h(
  localIso: string,
  nowMs: number | undefined,
  tz: string
): boolean | null {
  if (nowMs === undefined || !Number.isFinite(nowMs)) return null;
  const target = getLocalParts(localIso, tz);
  const nowParts = formatLocalDateParts(nowMs, tz);
  if (!target || !nowParts) return null;
  const targetMs = Date.parse(`${target.date}T${String(target.hour).padStart(2, "0")}:00:00Z`);
  const nowLocalMs = Date.parse(
    `${nowParts.date}T${String(nowParts.hour).padStart(2, "0")}:00:00Z`
  );
  return Number.isFinite(targetMs) && Number.isFinite(nowLocalMs)
    ? targetMs - nowLocalMs > 36 * 3_600_000
    : null;
}

function buildSpanTiming(
  startIso: string,
  endIso: string,
  peakStartIso: string,
  peakEndIso: string | null,
  peakPrefix: string | null,
  tz: string,
  beyond48h: boolean
): TimingAnalysis {
  const a = formatIsoPhrase(startIso, tz);
  const b = formatIsoPhrase(endIso, tz);
  let timing = a && b && a !== b ? `${a} through ${b}` : (a ?? "Over the next few days");
  const pStart = getLocalParts(peakStartIso, tz);
  const pEnd = peakEndIso ? getLocalParts(peakEndIso, tz) : null;
  if (pStart && peakPrefix) timing += `; ${peakPrefix} ${formatDayPart(pStart, pEnd)}`;
  return {
    peakDayLabel: pStart?.weekday ?? null,
    peakDayDate: pStart?.date ?? null,
    timingSummary: `${capitalize(timing)}.`,
    beyond48h,
  };
}

function resolveStormTiming(input: StormBriefingInput, m: StormMetrics): TimingAnalysis {
  const nwsBins = (m.nwsSnow?.bins ?? []).filter(
    (b) => (b.snowIn ?? 0) >= 0.1 || (b.iceIn ?? 0) >= 0.02
  );
  if (m.nwsSnow && nwsBins.length > 0) {
    const first = nwsBins[0]!;
    const last = nwsBins[nwsBins.length - 1]!;
    return buildSpanTiming(
      first.startIso,
      last.endIso,
      m.nwsSnow.peakWindowStartIso ?? first.startIso,
      m.nwsSnow.peakWindowEndIso ?? first.endIso,
      (m.nwsSnow.peakWindowSnowIn ?? 0) >= 0.5 ? "heaviest snow" : null,
      m.timeZone,
      true
    );
  }
  const horizon: readonly HourlyForecastPoint[] = (input.forecast?.hourly ?? []).slice(0, 120);
  const snowHours = horizon.filter((h) => (h.snowfallIn ?? 0) >= 0.05);
  if (snowHours.length > 0) {
    const first = snowHours[0]!;
    const last = snowHours[snowHours.length - 1]!;
    const peak = snowHours.reduce((b, h) => ((h.snowfallIn ?? 0) > (b.snowfallIn ?? 0) ? h : b));
    const beyond48h =
      isLocalTimeBeyond36h(first.validTime, input.nowMs, m.timeZone) ?? horizon.indexOf(peak) >= 40;
    return buildSpanTiming(
      first.validTime,
      last.validTime,
      peak.validTime,
      null,
      "heaviest around",
      m.timeZone,
      beyond48h
    );
  }
  let bestIdx = -1;
  let bestVal = 0;
  m.nearDaily.forEach((d, i) => {
    if ((d.snowfallSumIn ?? 0) > bestVal) {
      bestVal = d.snowfallSumIn ?? 0;
      bestIdx = i;
    }
  });
  const bestDay = bestIdx >= 0 ? m.nearDaily[bestIdx] : null;
  const peakParts = bestDay ? getLocalParts(bestDay.date, m.timeZone) : null;
  return {
    peakDayLabel: peakParts?.weekday ?? null,
    peakDayDate: bestDay?.date ?? null,
    timingSummary: peakParts?.weekday
      ? `Main winter weather window centers on ${peakParts.weekday}.`
      : "Winter system approaching over the next 2–4 days.",
    beyond48h: bestIdx >= 2,
  };
}

function extractModelStormSnow(
  models: readonly ModelSummaryRow[],
  beyond48h = false
): Array<{ readonly label: string; readonly snowIn: number }> {
  const hasExt = models.some(
    (m) => m.status === "ok" && (m.snow96hIn != null || m.snow72hIn != null)
  );
  const out: Array<{ readonly label: string; readonly snowIn: number }> = [];
  for (const m of models) {
    if (m.status !== "ok") continue;
    const val = m.snow96hIn ?? m.snow72hIn ?? (beyond48h || hasExt ? null : m.snow48hIn);
    if (val !== null && Number.isFinite(val)) out.push({ label: m.label, snowIn: round(val, 1) });
  }
  return out.sort((a, b) => a.snowIn - b.snowIn);
}

export function computeStormSnowSpread(
  models: readonly ModelSummaryRow[]
): { readonly min: number; readonly max: number; readonly spread: number } | null {
  const list = extractModelStormSnow(models);
  if (list.length < 2) return null;
  const min = list[0]!.snowIn;
  const max = list[list.length - 1]!.snowIn;
  return { min, max, spread: round(max - min, 1) };
}

function collectStormMetrics(input: StormBriefingInput): StormMetrics {
  const nwsSnow = input.forecast?.nwsSnow ?? null;
  const win = input.ensemble?.windows.h96 ?? input.ensemble?.windows.h72 ?? null;
  const nearDaily = (input.forecast?.daily ?? []).slice(0, 5);
  const dailySnows = finiteNums(nearDaily.map((d) => d.snowfallSumIn));
  const rawP10 = win?.snowIn.p10 ?? null;
  const rawP50 = win?.snowIn.p50 ?? null;
  const rawP90 = win?.snowIn.p90 ?? null;
  const snowP50In = rawP50;
  const snowP10In = rawP10 !== null && snowP50In !== null ? Math.min(rawP10, snowP50In) : rawP10;
  const snowP90In = rawP90 !== null && snowP50In !== null ? Math.max(rawP90, snowP50In) : rawP90;
  return {
    timeZone:
      input.timezone ?? input.forecast?.timezone ?? input.ensemble?.timezone ?? "America/Chicago",
    winterAlerts: (input.alerts ?? []).filter((a) => WINTER_ALERT_RE.test(a.event)),
    nwsSnow,
    nwsSnowIn: nwsSnow?.totalSnow96hIn ?? null,
    nwsIceIn: nwsSnow?.totalIce96hIn ?? null,
    snowP10In,
    snowP50In,
    snowP90In,
    snowExceedance: win?.snowExceedance ?? null,
    pointOdds: input.winterMap?.pointOdds ?? null,
    nearDaily,
    maxDailySnow: dailySnows.length > 0 ? Math.max(...dailySnows) : null,
  };
}

const hasStormTrigger = (m: StormMetrics): boolean =>
  m.winterAlerts.length > 0 ||
  (m.nwsSnowIn ?? 0) >= 1.0 ||
  (m.nwsIceIn ?? 0) >= 0.1 ||
  (m.snowP90In ?? 0) >= 1.5 ||
  (m.snowP50In ?? 0) >= 0.8 ||
  (m.maxDailySnow ?? 0) >= 1.0 ||
  Boolean(m.pointOdds?.snow4PctRange || m.pointOdds?.ice025PctRange) ||
  (m.pointOdds?.wsoPct ?? 0) >= 10;

const isIceOnly = (m: StormMetrics): boolean =>
  (m.nwsIceIn ?? 0) >= 0.1 &&
  (m.nwsSnowIn ?? 0) < 1 &&
  (m.snowP90In ?? 0) < 1.5 &&
  (m.maxDailySnow ?? 0) < 1;

const hasMixRisk = (m: StormMetrics, w: WinterRealitySummary | null): boolean =>
  Boolean(w?.rainSnowLineRisk) ||
  m.pointOdds?.precipTypeAtPoint === "mix" ||
  m.pointOdds?.precipTypeAtPoint === "freezingRain";

function resolveTone(m: StormMetrics): "advisory" | "watch" | "warning" {
  const events = m.winterAlerts.map((a) => a.event).join(" | ");
  const isWarning =
    WARNING_ALERT_RE.test(events) ||
    (m.nwsSnowIn ?? 0) >= 6 ||
    (m.snowP50In ?? 0) >= 6 ||
    (m.nwsIceIn ?? 0) >= 0.25 ||
    (m.pointOdds?.wsoPct ?? 0) >= 50;
  if (isWarning) return "warning";
  const isWatch =
    WATCH_ALERT_RE.test(events) ||
    (m.nwsSnowIn ?? 0) >= 3 ||
    (m.snowP50In ?? 0) >= 3 ||
    (m.snowP90In ?? 0) >= 6 ||
    (m.pointOdds?.wsoPct ?? 0) >= 30 ||
    Boolean(m.pointOdds?.snow4PctRange);
  return isWatch ? "watch" : "advisory";
}

const hasAnySpatialBands = (w?: WinterMapApiResponse | null): boolean =>
  Boolean(
    w &&
      (w.pwpfBands.length > 0 ||
        w.wsoBands.length > 0 ||
        w.chartPrecip.length > 0 ||
        w.regionalGrid.some((p) => (p.snow96hIn ?? 0) >= 0.5))
  );

/**
 * Synthesizes a plain-English multi-day winter storm briefing strictly from
 * deterministic forecast, NWS gridpoint, ensemble, model, and WPC inputs.
 * Returns null on quiet days so calm weather never renders filler copy.
 */
export function buildUpcomingStormBriefing(
  input: StormBriefingInput
): UpcomingStormBriefing | null {
  const m = collectStormMetrics(input);
  if (!hasStormTrigger(m)) return null;

  const timing = resolveStormTiming(input, m);
  const modelTotals = extractModelStormSnow(input.models?.models ?? [], timing.beyond48h);
  const modelMin = modelTotals[0]?.snowIn ?? null;
  const modelMax = modelTotals[modelTotals.length - 1]?.snowIn ?? null;
  const ensSpread =
    m.snowP10In !== null && m.snowP90In !== null ? round(m.snowP90In - m.snowP10In, 1) : null;
  const wide =
    (modelMin !== null && modelMax !== null && round(modelMax - modelMin, 1) >= 3.5) ||
    (ensSpread ?? 0) >= 4;
  const tone = resolveTone(m);
  const ice = isIceOnly(m);
  const winter = input.models?.winter ?? null;
  const guardedHigh =
    m.snowP90In !== null && m.nwsSnowIn !== null ? Math.max(m.snowP90In, m.nwsSnowIn) : m.snowP90In;

  return {
    headline: buildHeadline(m, tone, timing.peakDayLabel, wide, ice),
    timingSummary: timing.timingSummary,
    snowRangeText: formatSnowRangeText(m, modelMin, modelMax, ice),
    nwsOfficialText: formatNwsOfficialText(m),
    exceedanceText: buildExceedanceText(m.pointOdds, m.snowExceedance),
    uncertaintyText: buildUncertaintyText(modelTotals, ensSpread, hasMixRisk(m, winter)),
    impactsText: buildImpactsText(m, winter, timing.peakDayDate, ice),
    snowP10In: m.snowP10In,
    snowP50In: m.snowP50In,
    snowP90In: guardedHigh,
    nwsOfficialSnowIn: m.nwsSnowIn,
    modelMinSnowIn: modelMin,
    modelMaxSnowIn: modelMax,
    peakDayLabel: timing.peakDayLabel,
    tone,
    hasSpatialBands: hasAnySpatialBands(input.winterMap),
  };
}
