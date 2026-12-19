import type {
  ClimateApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";
import type {
  DailyForecastPoint,
  HourlyForecastPoint,
  ModelSummaryRow,
  PTypeRisk,
  SemanticTone,
  WindowAgreementSummary,
} from "@/lib/types/weather";
import { formatHourTick } from "./forecast-utils";
import { deconstructPop, type PopDeconstruction } from "./pop-deconstruct";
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
}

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
  const make = (label: string, tone: SemanticTone, detail: string): DewPointComfort => ({
    label,
    tone,
    detail,
    dewpointF: dp,
  });
  if (dp < 25)
    return make(
      "Very dry",
      "accent",
      `Dew point ${dp}°F — very dry air with quick cooling after sunset.`
    );
  if (dp < 50) {
    return make(
      "Crisp",
      "sage",
      spread !== null && spread <= 4
        ? `Dew point ${dp}°F sits near air temp, with patchy mist or fog possible.`
        : `Dew point ${dp}°F keeps the air crisp and dry.`
    );
  }
  if (dp < 60)
    return make("Comfortable", "sage", `Dew point ${dp}°F is comfortable for time outdoors.`);
  if (dp < 65) return make("Humid", "teal", `Dew point ${dp}°F feels mildly humid.`);
  if (dp < 70) return make("Muggy", "amber", `Dew point ${dp}°F feels sticky outdoors.`);
  return make("Oppressive", "rose", `Dew point ${dp}°F brings heavy, oppressive humidity.`);
}

interface WetWindowSpan {
  readonly startIdx: number;
  readonly endIdx: number;
  readonly peakProb: number | null;
  readonly windowPrecipIn: number | null;
}

function finiteOrNull(v: number | null): number | null {
  return v !== null && Number.isFinite(v) ? v : null;
}

function summarizeWetSpan(
  next24: readonly HourlyForecastPoint[],
  startIdx: number,
  endIdx: number
): WetWindowSpan {
  let peakProb: number | null = null;
  let precipSum = 0;
  let hasPrecip = false;
  for (let i = startIdx; i <= endIdx; i++) {
    const pt = next24[i]!;
    const prob = finiteOrNull(pt.precipProbPct);
    const precip = finiteOrNull(pt.precipIn);
    if (prob !== null) peakProb = peakProb === null ? prob : Math.max(peakProb, prob);
    if (precip !== null) {
      precipSum += precip;
      hasPrecip = true;
    }
  }
  return { startIdx, endIdx, peakProb, windowPrecipIn: hasPrecip ? round(precipSum, 2) : null };
}

function extractWetWindows(next24: readonly HourlyForecastPoint[]): WetWindowSpan[] {
  const windows: WetWindowSpan[] = [];
  let activeStart: number | null = null;
  for (let i = 0; i < next24.length; i++) {
    const pt = next24[i]!;
    const wet =
      (finiteOrNull(pt.precipProbPct) ?? 0) >= 25 || (finiteOrNull(pt.precipIn) ?? 0) >= 0.01;
    if (wet && activeStart === null) {
      activeStart = i;
    } else if (!wet && activeStart !== null) {
      windows.push(summarizeWetSpan(next24, activeStart, i - 1));
      activeStart = null;
    }
  }
  if (activeStart !== null) {
    windows.push(summarizeWetSpan(next24, activeStart, next24.length - 1));
  }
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

  const probs = next24
    .map((h) => h.precipProbPct)
    .filter((v): v is number => finiteOrNull(v) !== null);
  const peakProbPct = probs.length > 0 ? Math.max(...probs) : null;
  const precipVals = next24
    .map((h) => h.precipIn)
    .filter((v): v is number => finiteOrNull(v) !== null);
  const totalExpectedIn =
    precipVals.length > 0
      ? round(
          precipVals.reduce((sum, v) => sum + v, 0),
          2
        )
      : null;

  const windows = extractWetWindows(next24);
  if (windows.length === 0) {
    return {
      hasWetWindow: false,
      summary:
        peakProbPct !== null && peakProbPct >= 10
          ? `Mostly dry next 24h (peak ${peakProbPct}%)`
          : "Dry over the next 24 hours",
      peakProbPct,
      windowLabel: "Dry",
      totalExpectedIn,
    };
  }

  const primary = [...windows].sort(
    (a, b) =>
      (b.peakProb ?? -1) - (a.peakProb ?? -1) || (b.windowPrecipIn ?? -1) - (a.windowPrecipIn ?? -1)
  )[0]!;
  const startStr = formatHourTick(next24[primary.startIdx]!.validTime, false);
  const endStr = formatHourTick(next24[primary.endIdx]!.validTime, false);
  const windowLabel =
    primary.startIdx === primary.endIdx ? `Around ${startStr}` : `${startStr}–${endStr}`;
  const details: string[] = [];
  if (primary.peakProb !== null) details.push(`peak ${primary.peakProb}%`);
  if (primary.windowPrecipIn !== null && primary.windowPrecipIn >= 0.01) {
    details.push(`~${primary.windowPrecipIn.toFixed(2)}"`);
  }
  const detailSuffix = details.length > 0 ? ` (${details.join(" · ")})` : "";
  return {
    hasWetWindow: true,
    summary: `Wettest window ${windowLabel}${detailSuffix}`,
    peakProbPct,
    windowLabel,
    totalExpectedIn,
  };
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
      activeCount: active.length,
    };
  }
  const maxTemps = active
    .map((m) => m.maxTemp24hF)
    .filter((v): v is number => finiteOrNull(v) !== null);
  const qpfs = active.map((m) => m.qpf24hIn).filter((v): v is number => finiteOrNull(v) !== null);
  const tempSpreadF =
    maxTemps.length >= 2 ? round(Math.max(...maxTemps) - Math.min(...maxTemps), 1) : null;
  const qpfSpreadIn = qpfs.length >= 2 ? round(Math.max(...qpfs) - Math.min(...qpfs), 2) : null;

  const spreadParts: string[] = [];
  if (tempSpreadF !== null) spreadParts.push(`${tempSpreadF}° temp`);
  if (qpfSpreadIn !== null && qpfSpreadIn >= 0.01) {
    spreadParts.push(`${qpfSpreadIn.toFixed(2)}" precip`);
  }
  const spreadSummary = spreadParts.length > 0 ? ` (${spreadParts.join(", ")} spread)` : "";

  const build = (label: string, tone: SemanticTone, detail: string): ModelConsensusSummary => ({
    label,
    tone,
    detail,
    tempSpreadF,
    qpfSpreadIn,
    activeCount: active.length,
  });
  if ((qpfSpreadIn !== null && qpfSpreadIn >= 0.35) || (tempSpreadF !== null && tempSpreadF >= 7)) {
    return build(
      "Low agreement",
      "amber",
      `${active.length} models disagree${spreadSummary}; expect forecast shifts.`
    );
  }
  if ((qpfSpreadIn !== null && qpfSpreadIn >= 0.15) || (tempSpreadF !== null && tempSpreadF >= 4)) {
    return build("Moderate", "accent", `${active.length} models generally agree${spreadSummary}.`);
  }
  return build(
    "High agreement",
    "sage",
    `${active.length} models closely aligned${spreadSummary}.`
  );
}

function inferSnowLikely(
  dominantPType: PTypeRisk | null,
  todayForecast: DailyForecastPoint | null,
  h24: WindowAgreementSummary | null,
  currentTempF: number | null
): boolean {
  if (dominantPType === "freezing-rain-risk") return false;
  if (
    (todayForecast?.snowfallSumIn ?? 0) >= 0.1 ||
    (h24?.snowIn.p50 ?? 0) >= 0.1 ||
    (h24?.conditionalSnowIn.p50 ?? 0) >= 0.2 ||
    dominantPType === "all-snow"
  ) {
    return true;
  }
  return (
    dominantPType !== "all-rain" &&
    currentTempF !== null &&
    currentTempF <= 33 &&
    (todayForecast?.tempMaxF ?? currentTempF) <= 35
  );
}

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
  const dominantPType = models?.winter?.dominantPType ?? null;
  return deconstructPop({
    window24h: h24,
    times: ps?.times,
    ...timeWindow,
    rainMm: ps?.rainMm ?? [],
    showersMm: ps?.showersMm ?? [],
    capeJKg: ps?.capeJKg ?? [],
    pressureMslHpa: ps?.pressureMslHpa ?? [],
    snowLikely: inferSnowLikely(dominantPType, todayForecast, h24, currentTempF),
    freezingRainLikely: dominantPType === "freezing-rain-risk",
  });
}

const climateDeparture = (high: number | null, norm: number | null) =>
  high !== null && norm !== null ? Math.round(high - norm) : null;

export function buildWeatherNuanceSnapshot(params: {
  readonly observations: ObservationsApiResponse | null;
  readonly forecast: ForecastApiResponse | null;
  readonly ensemble: EnsembleApiResponse | null;
  readonly models: ModelsApiResponse | null;
  readonly climate: ClimateApiResponse | null;
  readonly now?: Date;
  readonly nowIso?: string;
}): WeatherNuanceSnapshot {
  const primaryObs =
    params.observations?.observations.find((o) => o.role === "primary") ??
    params.observations?.observations[0] ??
    null;

  const timezone =
    params.forecast?.timezone ?? params.models?.timezone ?? params.ensemble?.timezone;
  const timeWindow: TimeWindowOptions = {
    timezone,
    now: params.now,
    nowIso: params.nowIso,
  };

  const todayForecast = selectTodayForecast(params.forecast?.daily ?? [], timeWindow);
  const nowHourly = selectCurrentHourlyPoint(params.forecast?.hourly ?? [], timeWindow);
  const currentTempF = primaryObs?.tempF ?? nowHourly?.tempF ?? null;
  const h24 = params.ensemble?.windows.h24 ?? null;
  const deconstruction = buildDeconstruction(
    params.ensemble,
    params.models,
    todayForecast,
    currentTempF,
    timeWindow
  );

  return {
    deconstruction,
    decisionHeadline: deconstruction?.headline ?? "Loading outlook",
    decisionDetail: deconstruction?.detail ?? "Checking model agreement and timing.",
    decisionTone: deconstruction ? STORY_TONE[deconstruction.storyType] : "accent",
    agreementPct: h24?.agreementPct ?? null,
    wetMembers: h24?.wetMembers ?? 0,
    validMembers: h24?.validMembers ?? 0,
    conditionalP50In: h24?.conditionalQpfIn.p50 ?? null,
    conditionalP90In: h24?.conditionalQpfIn.p90 ?? null,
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
  };
}
