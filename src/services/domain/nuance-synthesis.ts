import type {
  ClimateApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
  WinterMapApiResponse,
} from "@/lib/types/dashboard";
import type {
  ActiveAlert,
  DailyForecastPoint,
  HourlyForecastPoint,
  ModelSummaryRow,
  PTypeRisk,
  SemanticTone,
  UpcomingStormBriefing,
  WindowAgreementSummary,
} from "@/lib/types/weather";
import { formatHourTick } from "./forecast-utils";
import { deconstructPop, type PopDeconstruction } from "./pop-deconstruct";
import { buildUpcomingStormBriefing, computeStormSnowSpread } from "./storm-briefing";
import { finiteNums } from "./storm-briefing-copy";
import {
  selectCurrentHourlyPoint,
  selectTodayForecast,
  sliceRollingWindow,
  type TimeWindowOptions,
} from "./time-window";
import { round } from "./units";

export interface DewPointComfort {
  readonly label: string;
  readonly tone: SemanticTone;
  readonly detail: string;
  readonly dewpointF: number | null;
}

export interface PrecipTimingSummary {
  readonly hasWetWindow: boolean;
  readonly summary: string;
  readonly peakProbPct: number | null;
  readonly windowLabel: string | null;
  readonly totalExpectedIn: number | null;
}

export interface ModelConsensusSummary {
  readonly label: string;
  readonly tone: SemanticTone;
  readonly detail: string;
  readonly tempSpreadF: number | null;
  readonly qpfSpreadIn: number | null;
  readonly snowSpreadIn?: number | null;
  readonly activeCount: number;
}

export interface WeatherNuanceSnapshot {
  readonly deconstruction: PopDeconstruction | null;
  readonly decisionHeadline: string;
  readonly decisionDetail: string;
  readonly decisionTone: SemanticTone;
  readonly agreementPct: number | null;
  readonly wetMembers: number;
  readonly validMembers: number;
  readonly conditionalP50In: number | null;
  readonly conditionalP90In: number | null;
  readonly dewPointComfort: DewPointComfort;
  readonly precipTiming: PrecipTimingSummary;
  readonly modelConsensus: ModelConsensusSummary;
  readonly climateDepartureF: number | null;
  readonly upcomingStorm: UpcomingStormBriefing | null;
}

const DEW_BANDS: readonly (readonly [number, string, SemanticTone, string])[] = [
  [25, "Very dry", "accent", "very dry air with quick cooling after sunset."],
  [60, "Comfortable", "sage", "is comfortable for time outdoors."],
  [65, "Humid", "teal", "feels mildly humid."],
  [70, "Muggy", "amber", "feels sticky outdoors."],
  [Infinity, "Oppressive", "rose", "brings heavy, oppressive humidity."],
];

export function describeDewPointComfort(
  dewpointF: number | null,
  tempF: number | null
): DewPointComfort {
  if (dewpointF === null || !Number.isFinite(dewpointF)) {
    return {
      label: "",
      tone: "neutral",
      detail: "Dew point measures actual moisture in the air.",
      dewpointF: null,
    };
  }
  const dp = Math.round(dewpointF);
  const spread = tempF !== null && Number.isFinite(tempF) ? Math.round(tempF - dewpointF) : null;
  if (dp >= 25 && dp < 50) {
    const detail =
      spread !== null && spread <= 4
        ? `Dew point ${dp}°F sits near air temp, with patchy mist or fog possible.`
        : `Dew point ${dp}°F keeps the air crisp and dry.`;
    return { label: "Crisp", tone: "sage", detail, dewpointF: dp };
  }
  const [, label, tone, tail] = DEW_BANDS.find(([max]) => dp < max)!;
  const sep = label === "Very dry" ? " — " : " ";
  return { label, tone, detail: `Dew point ${dp}°F${sep}${tail}`, dewpointF: dp };
}

interface WetWindowSpan {
  readonly startIdx: number;
  readonly endIdx: number;
  readonly peakProb: number | null;
  readonly windowPrecipIn: number | null;
}

const finiteOrNull = (v: number | null | undefined): number | null =>
  v !== null && v !== undefined && Number.isFinite(v) ? v : null;

const sumOrNull = (vals: readonly number[]): number | null =>
  vals.length > 0
    ? round(
        vals.reduce((s, v) => s + v, 0),
        2
      )
    : null;

function extractWetWindows(next24: readonly HourlyForecastPoint[]): WetWindowSpan[] {
  const windows: WetWindowSpan[] = [];
  let activeStart: number | null = null;
  const pushSpan = (startIdx: number, endIdx: number) => {
    const slice = next24.slice(startIdx, endIdx + 1);
    const probs = finiteNums(slice.map((p) => p.precipProbPct));
    windows.push({
      startIdx,
      endIdx,
      peakProb: probs.length > 0 ? Math.max(...probs) : null,
      windowPrecipIn: sumOrNull(finiteNums(slice.map((p) => p.precipIn))),
    });
  };
  for (let i = 0; i < next24.length; i++) {
    const pt = next24[i]!;
    const wet =
      (finiteOrNull(pt.precipProbPct) ?? 0) >= 25 || (finiteOrNull(pt.precipIn) ?? 0) >= 0.01;
    if (wet && activeStart === null) activeStart = i;
    else if (!wet && activeStart !== null) {
      pushSpan(activeStart, i - 1);
      activeStart = null;
    }
  }
  if (activeStart !== null) pushSpan(activeStart, next24.length - 1);
  return windows;
}

export function findPrecipWindows(
  hourly: readonly HourlyForecastPoint[],
  options?: TimeWindowOptions
): PrecipTimingSummary {
  const next24 = sliceRollingWindow(
    hourly,
    hourly.map((h) => h.validTime),
    24,
    options
  );
  if (next24.length === 0) {
    return {
      hasWetWindow: false,
      summary: "Timing unavailable",
      peakProbPct: null,
      windowLabel: null,
      totalExpectedIn: null,
    };
  }
  const probs = finiteNums(next24.map((h) => h.precipProbPct));
  const peakProbPct = probs.length > 0 ? Math.max(...probs) : null;
  const totalExpectedIn = sumOrNull(finiteNums(next24.map((h) => h.precipIn)));
  const windows = extractWetWindows(next24);
  if (windows.length === 0) {
    const summary =
      peakProbPct !== null && peakProbPct >= 10
        ? `Mostly dry next 24h (peak ${peakProbPct}%)`
        : "Dry over the next 24 hours";
    return { hasWetWindow: false, summary, peakProbPct, windowLabel: "Dry", totalExpectedIn };
  }
  const primary = [...windows].sort(
    (a, b) =>
      (b.peakProb ?? -1) - (a.peakProb ?? -1) || (b.windowPrecipIn ?? -1) - (a.windowPrecipIn ?? -1)
  )[0]!;
  const startStr = formatHourTick(next24[primary.startIdx]!.validTime, false);
  const endStr = formatHourTick(next24[primary.endIdx]!.validTime, false);
  const windowLabel =
    primary.startIdx === primary.endIdx ? `Around ${startStr}` : `${startStr}–${endStr}`;
  const details = [
    primary.peakProb !== null ? `peak ${primary.peakProb}%` : null,
    primary.windowPrecipIn !== null && primary.windowPrecipIn >= 0.01
      ? `~${primary.windowPrecipIn.toFixed(2)}"`
      : null,
  ].filter(Boolean);
  return {
    hasWetWindow: true,
    summary: `Wettest window ${windowLabel}${details.length > 0 ? ` (${details.join(" · ")})` : ""}`,
    peakProbPct,
    windowLabel,
    totalExpectedIn,
  };
}

function resolveConsensusVerdict(
  count: number,
  tempSpreadF: number | null,
  qpfSpreadIn: number | null,
  stormSnow: { readonly min: number; readonly max: number; readonly spread: number } | null
): { readonly label: string; readonly tone: SemanticTone; readonly detail: string } {
  const parts = [
    tempSpreadF !== null ? `${tempSpreadF}° temp` : null,
    qpfSpreadIn !== null && qpfSpreadIn >= 0.01 ? `${qpfSpreadIn.toFixed(2)}" precip` : null,
  ].filter(Boolean);
  const sp = parts.length > 0 ? ` (${parts.join(", ")} spread)` : "";
  const mk = (label: string, tone: SemanticTone, detail: string) => ({ label, tone, detail });
  if ((qpfSpreadIn ?? 0) >= 0.35 || (tempSpreadF ?? 0) >= 7) {
    return mk("Low agreement", "amber", `${count} models disagree${sp}; expect forecast shifts.`);
  }
  if (stormSnow && stormSnow.spread >= 4) {
    return mk(
      "Low agreement",
      "amber",
      `${count} models diverge on upcoming snow (${stormSnow.min}"–${stormSnow.max}"); expect forecast shifts.`
    );
  }
  if ((qpfSpreadIn ?? 0) >= 0.15 || (tempSpreadF ?? 0) >= 4) {
    return mk("Moderate", "accent", `${count} models generally agree${sp}.`);
  }
  if (stormSnow && stormSnow.spread >= 2) {
    return mk(
      "Moderate",
      "accent",
      `${count} models show moderate snow spread (${stormSnow.min}"–${stormSnow.max}").`
    );
  }
  return mk("High agreement", "sage", `${count} models closely aligned${sp}.`);
}

export function computeModelConsensus(models: readonly ModelSummaryRow[]): ModelConsensusSummary {
  const active = models.filter((m) => m.status === "ok");
  if (active.length < 2) {
    return {
      label: active.length === 1 ? "Single model" : "—",
      tone: "neutral",
      detail: "Comparing NBM, HRRR, GFS, ECMWF, and ICON once models load.",
      tempSpreadF: null,
      qpfSpreadIn: null,
      snowSpreadIn: null,
      activeCount: active.length,
    };
  }
  const maxTemps = finiteNums(active.map((m) => m.maxTemp24hF));
  const qpfs = finiteNums(active.map((m) => m.qpf24hIn));
  const tempSpreadF =
    maxTemps.length >= 2 ? round(Math.max(...maxTemps) - Math.min(...maxTemps), 1) : null;
  const qpfSpreadIn = qpfs.length >= 2 ? round(Math.max(...qpfs) - Math.min(...qpfs), 2) : null;
  const stormSnow = computeStormSnowSpread(active);
  return {
    ...resolveConsensusVerdict(active.length, tempSpreadF, qpfSpreadIn, stormSnow),
    tempSpreadF,
    qpfSpreadIn,
    snowSpreadIn: stormSnow ? stormSnow.spread : null,
    activeCount: active.length,
  };
}

const inferSnowLikely = (
  dominantPType: PTypeRisk | null,
  todayForecast: DailyForecastPoint | null,
  h24: WindowAgreementSummary | null,
  currentTempF: number | null
): boolean => {
  if (dominantPType === "freezing-rain-risk") return false;
  const direct =
    (todayForecast?.snowfallSumIn ?? 0) >= 0.1 ||
    (h24?.snowIn.p50 ?? 0) >= 0.1 ||
    (h24?.conditionalSnowIn.p50 ?? 0) >= 0.2 ||
    dominantPType === "all-snow";
  return (
    direct ||
    (dominantPType !== "all-rain" &&
      currentTempF !== null &&
      currentTempF <= 33 &&
      (todayForecast?.tempMaxF ?? currentTempF) <= 35)
  );
};

const STORY_TONE: Record<PopDeconstruction["storyType"], SemanticTone> = {
  "dry-high-confidence": "sage",
  "boom-or-bust-miss": "amber",
  "widespread-significant": "rose",
  "light-scattered-cells": "teal",
  "widespread-light": "accent",
  uncertain: "accent",
};

function buildDeconstruction(
  ensemble: EnsembleApiResponse | null,
  models: ModelsApiResponse | null,
  todayForecast: DailyForecastPoint | null,
  currentTempF: number | null,
  timeWindow: TimeWindowOptions
): PopDeconstruction | null {
  const h24 = ensemble?.windows.h24 ?? null;
  if (!h24) return null;
  const ps = models?.primarySeries ?? null;
  const pType = models?.winter?.dominantPType ?? null;
  return deconstructPop({
    window24h: h24,
    times: ps?.times,
    ...timeWindow,
    rainMm: ps?.rainMm ?? [],
    showersMm: ps?.showersMm ?? [],
    capeJKg: ps?.capeJKg ?? [],
    pressureMslHpa: ps?.pressureMslHpa ?? [],
    snowLikely: inferSnowLikely(pType, todayForecast, h24, currentTempF),
    freezingRainLikely: pType === "freezing-rain-risk",
  });
}

const resolveNowMs = (now?: Date, nowIso?: string): number | undefined => {
  const ms = now ? now.getTime() : nowIso ? Date.parse(nowIso) : Number.NaN;
  return Number.isFinite(ms) ? ms : undefined;
};

const extractH24Fields = (h24: WindowAgreementSummary | null) => ({
  agreementPct: h24?.agreementPct ?? null,
  wetMembers: h24?.wetMembers ?? 0,
  validMembers: h24?.validMembers ?? 0,
  conditionalP50In: h24?.conditionalQpfIn.p50 ?? null,
  conditionalP90In: h24?.conditionalQpfIn.p90 ?? null,
});

const resolvePrimaryObs = (obs: ObservationsApiResponse | null) =>
  obs?.observations.find((o) => o.role === "primary") ?? obs?.observations[0] ?? null;

const climateDeparture = (high: number | null, norm: number | null) =>
  high !== null && norm !== null ? Math.round(high - norm) : null;

export function buildWeatherNuanceSnapshot(params: {
  readonly alerts?: readonly ActiveAlert[];
  readonly observations: ObservationsApiResponse | null;
  readonly forecast: ForecastApiResponse | null;
  readonly ensemble: EnsembleApiResponse | null;
  readonly models: ModelsApiResponse | null;
  readonly climate: ClimateApiResponse | null;
  readonly winterMap?: WinterMapApiResponse | null;
  readonly now?: Date;
  readonly nowIso?: string;
}): WeatherNuanceSnapshot {
  const primaryObs = resolvePrimaryObs(params.observations);
  const timezone =
    params.forecast?.timezone ?? params.models?.timezone ?? params.ensemble?.timezone;
  const timeWindow: TimeWindowOptions = { timezone, now: params.now, nowIso: params.nowIso };
  const todayForecast = selectTodayForecast(params.forecast?.daily ?? [], timeWindow);
  const nowHourly = selectCurrentHourlyPoint(params.forecast?.hourly ?? [], timeWindow);
  const currentTempF = primaryObs?.tempF ?? nowHourly?.tempF ?? null;
  const dec = buildDeconstruction(
    params.ensemble,
    params.models,
    todayForecast,
    currentTempF,
    timeWindow
  );

  return {
    deconstruction: dec,
    decisionHeadline: dec?.headline ?? "Loading outlook",
    decisionDetail: dec?.detail ?? "Checking model agreement and timing.",
    decisionTone: dec ? STORY_TONE[dec.storyType] : "accent",
    ...extractH24Fields(params.ensemble?.windows.h24 ?? null),
    dewPointComfort: describeDewPointComfort(
      primaryObs?.dewpointF ?? nowHourly?.dewpointF ?? null,
      currentTempF
    ),
    precipTiming: findPrecipWindows(params.forecast?.hourly ?? [], timeWindow),
    modelConsensus: computeModelConsensus(params.models?.models ?? []),
    climateDepartureF: climateDeparture(
      todayForecast?.tempMaxF ?? null,
      params.climate?.climate.normalHighF ?? null
    ),
    upcomingStorm: buildUpcomingStormBriefing({
      alerts: params.alerts ?? params.observations?.alerts,
      forecast: params.forecast,
      ensemble: params.ensemble,
      models: params.models,
      winterMap: params.winterMap,
      timezone,
      nowMs: resolveNowMs(params.now, params.nowIso),
    }),
  };
}
