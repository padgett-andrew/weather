import type { WindowAgreementSummary } from "@/lib/types/weather";
import { findCurrentHourIndex, type TimeWindowOptions } from "./time-window";
import { round } from "./units";

type PrecipRegime =
  | "dry"
  | "convective-popups"
  | "organized-convective"
  | "mixed-frontal"
  | "stratiform-synoptic"
  | "unknown";

export type PressureTrendLabel =
  "falling-rapidly" | "falling" | "steady" | "rising" | "rising-rapidly" | "unknown";

type ForecastStoryType =
  | "dry-high-confidence"
  | "boom-or-bust-miss"
  | "light-scattered-cells"
  | "widespread-light"
  | "widespread-significant"
  | "uncertain";

type ActiveHeadlineStory = "light-scattered-cells" | "widespread-significant" | "widespread-light";

export interface PopDeconstruction {
  readonly storyType: ForecastStoryType;
  readonly headline: string;
  readonly detail: string;
  readonly regime: PrecipRegime;
  /** 0..100 share of precipitation classified as convective showers */
  readonly convectiveSharePct: number | null;
  readonly peakCapeJKg: number | null;
  readonly pressureTrend: PressureTrendLabel;
  /** 6-hour MSLP delta in hPa (negative = falling pressure) */
  readonly pressureDelta6hHpa: number | null;
}

export interface RegimeInput extends TimeWindowOptions {
  readonly window24h: WindowAgreementSummary;
  readonly times?: readonly string[];
  readonly rainMm: readonly (number | null)[];
  readonly showersMm: readonly (number | null)[];
  readonly capeJKg: readonly (number | null)[];
  readonly pressureMslHpa: readonly (number | null)[];
  readonly snowLikely?: boolean;
  readonly freezingRainLikely?: boolean;
}

export function classifyPressureTrend(
  pressureMslHpa: readonly (number | null)[],
  startIndex = 0
): { label: PressureTrendLabel; delta6hHpa: number | null } {
  const safeStart = Math.max(0, Math.min(startIndex, pressureMslHpa.length));
  const window = pressureMslHpa.slice(safeStart, safeStart + 7);

  let firstIdx = -1;
  let lastIdx = -1;
  for (let i = 0; i < window.length; i++) {
    const v = window[i];
    if (typeof v === "number" && Number.isFinite(v)) {
      if (firstIdx === -1) firstIdx = i;
      lastIdx = i;
    }
  }

  if (firstIdx === -1 || firstIdx === lastIdx) {
    return { label: "unknown", delta6hHpa: null };
  }

  const delta = round(window[lastIdx]! - window[firstIdx]!, 1);
  if (delta <= -4.0) return { label: "falling-rapidly", delta6hHpa: delta };
  if (delta <= -1.5) return { label: "falling", delta6hHpa: delta };
  if (delta >= 4.0) return { label: "rising-rapidly", delta6hHpa: delta };
  if (delta >= 1.5) return { label: "rising", delta6hHpa: delta };
  return { label: "steady", delta6hHpa: delta };
}

function formatCondRange(median: number, p90: number | null): string {
  if (p90 !== null && p90 >= median + 0.08) {
    return `${median.toFixed(2)}"–${p90.toFixed(2)}"`;
  }
  return `around ${median.toFixed(2)}"`;
}

const HEADLINE_TABLE: Record<
  ActiveHeadlineStory,
  Record<PrecipRegime, readonly [rain: string, snow: string]>
> = {
  "light-scattered-cells": {
    "organized-convective": ["Isolated storms possible", "Isolated storms possible"],
    "convective-popups": ["Pop-up showers possible", "Pop-up showers possible"],
    "mixed-frontal": ["Passing showers possible", "Passing snow showers possible"],
    "stratiform-synoptic": ["Light rain possible", "Light snow possible"],
    dry: ["Light showers possible", "Light snow possible"],
    unknown: ["Light showers possible", "Light snow possible"],
  },
  "widespread-significant": {
    "organized-convective": ["Storms likely", "Storms likely"],
    "convective-popups": ["Showers and storms likely", "Showers and storms likely"],
    "mixed-frontal": ["Periods of rain likely", "Periods of snow likely"],
    "stratiform-synoptic": ["Steady rain likely", "Steady snow likely"],
    dry: ["Steady rain likely", "Steady snow likely"],
    unknown: ["Steady rain likely", "Steady snow likely"],
  },
  "widespread-light": {
    "organized-convective": ["Storms likely", "Storms likely"],
    "convective-popups": ["Pop-up showers likely", "Pop-up showers likely"],
    "mixed-frontal": ["Passing showers likely", "Passing snow showers likely"],
    "stratiform-synoptic": ["Light rain likely", "Light snow likely"],
    dry: ["Light rain likely", "Light snow likely"],
    unknown: ["Light rain likely", "Light snow likely"],
  },
};

const FREEZING_HEADLINES: Record<ActiveHeadlineStory, string> = {
  "light-scattered-cells": "Light freezing rain possible",
  "widespread-significant": "Freezing rain likely",
  "widespread-light": "Light freezing rain likely",
};

function formatNaturalHeadline(
  storyType: ActiveHeadlineStory,
  regime: PrecipRegime,
  snowLikely: boolean,
  freezingRainLikely: boolean
): string {
  if (freezingRainLikely) return FREEZING_HEADLINES[storyType];
  const pair = HEADLINE_TABLE[storyType][regime];
  return snowLikely ? pair[1] : pair[0];
}

function summarizeHourlyPrecip(
  rainMm: readonly (number | null)[],
  showersMm: readonly (number | null)[],
  startIdx: number
): { combined: number; convectiveSharePct: number | null } {
  let rainTotal = 0;
  let showerTotal = 0;
  let hasBreakdown = false;
  const endIdx = Math.min(startIdx + 24, Math.max(rainMm.length, showersMm.length));
  for (let i = startIdx; i < endIdx; i++) {
    const r = rainMm[i];
    const s = showersMm[i];
    if (r !== null && r !== undefined && !Number.isNaN(r)) {
      rainTotal += r;
      hasBreakdown = true;
    }
    if (s !== null && s !== undefined && !Number.isNaN(s)) {
      showerTotal += s;
      hasBreakdown = true;
    }
  }
  const combined = rainTotal + showerTotal;
  const convectiveSharePct =
    hasBreakdown && combined > 0.1 ? Math.round((showerTotal / combined) * 100) : null;
  return { combined, convectiveSharePct };
}

function classifyPrecipRegime(params: {
  agreement: number | null;
  combined: number;
  peakCapeJKg: number | null;
  convectiveSharePct: number | null;
  pressureTrend: PressureTrendLabel;
}): PrecipRegime {
  const { agreement, combined, peakCapeJKg, convectiveSharePct, pressureTrend } = params;
  if (agreement !== null && agreement < 15 && combined < 0.25) return "dry";
  const falling = pressureTrend === "falling" || pressureTrend === "falling-rapidly";
  if (
    (peakCapeJKg !== null && peakCapeJKg >= 1000) ||
    (convectiveSharePct !== null && convectiveSharePct >= 60 && falling)
  ) {
    return "organized-convective";
  }
  if (
    (convectiveSharePct !== null && convectiveSharePct >= 60) ||
    (peakCapeJKg !== null && peakCapeJKg >= 250)
  ) {
    return "convective-popups";
  }
  if (convectiveSharePct !== null && convectiveSharePct >= 25) {
    return "mixed-frontal";
  }
  if (agreement !== null && agreement >= 15) return "stratiform-synoptic";
  return "unknown";
}

function formatSnowAmount(median: number, p90: number | null): string {
  if (p90 !== null && p90 >= median + 0.5) {
    return `${median.toFixed(1)}"–${p90.toFixed(1)}"`;
  }
  return `around ${median.toFixed(1)}"`;
}

function formatStoryDetail(params: {
  story: ActiveHeadlineStory | "boom-or-bust-miss";
  useSnow: boolean;
  condMedian: number | null;
  condP90: number | null;
  condSnowMedian: number | null;
  condSnowP90: number | null;
}): string {
  const { story, useSnow, condMedian, condP90, condSnowMedian, condSnowP90 } = params;
  if (story === "boom-or-bust-miss") {
    return useSnow && condSnowMedian !== null
      ? `Most runs miss the area, but snowier scenarios bring ${formatSnowAmount(condSnowMedian, condSnowP90)} snow.`
      : `Most runs miss the area, but wet scenarios bring ${formatCondRange(condMedian!, condP90)}.`;
  }
  if (story === "light-scattered-cells") {
    if (useSnow && condSnowMedian !== null) {
      return `Only a minority of models bring snow, with ${formatSnowAmount(condSnowMedian, condSnowP90)} possible.`;
    }
    return condMedian !== null && condMedian >= 0.05
      ? `Only a minority of models turn wet, averaging around ${condMedian.toFixed(2)}".`
      : "Only a minority of models turn wet, with light amounts.";
  }
  if (story === "widespread-significant") {
    return useSnow && condSnowMedian !== null
      ? `Strong model agreement for ${formatSnowAmount(condSnowMedian, condSnowP90)} snow over the next 24 hours.`
      : `Strong model agreement for ${formatCondRange(condMedian!, condP90)} over the next 24 hours.`;
  }
  if (useSnow && condSnowMedian !== null) {
    return `Most models agree on light snow (${formatSnowAmount(condSnowMedian, condSnowP90)}).`;
  }
  return condMedian !== null && condMedian >= 0.05
    ? `Most models agree on light amounts around ${condMedian.toFixed(2)}".`
    : "Most models agree on light amounts through tomorrow.";
}

function buildStoryOutcome(params: {
  agreement: number | null;
  condMedian: number | null;
  condP90: number | null;
  condSnowMedian: number | null;
  condSnowP90: number | null;
  regime: PrecipRegime;
  snowLikely: boolean;
  freezingRainLikely: boolean;
}): Pick<PopDeconstruction, "storyType" | "headline" | "detail"> {
  const { agreement, condMedian, regime, snowLikely, freezingRainLikely } = params;
  const useSnow =
    snowLikely &&
    !freezingRainLikely &&
    params.condSnowMedian !== null &&
    params.condSnowMedian >= 0.3;

  if (agreement === null) {
    return {
      storyType: "uncertain",
      headline: "Outlook unavailable",
      detail: "Ensemble totals haven’t loaded yet.",
    };
  }
  if (agreement < 15) {
    return { storyType: "dry-high-confidence", headline: "Dry next 24 hours", detail: "" };
  }
  if (agreement < 50 && condMedian !== null && condMedian >= 0.25) {
    return {
      storyType: "boom-or-bust-miss",
      headline: "Boom-or-bust storm track",
      detail: formatStoryDetail({ ...params, story: "boom-or-bust-miss", useSnow }),
    };
  }
  const storyType: ActiveHeadlineStory =
    agreement < 50
      ? "light-scattered-cells"
      : condMedian !== null && condMedian >= 0.35
        ? "widespread-significant"
        : "widespread-light";
  return {
    storyType,
    headline: formatNaturalHeadline(storyType, regime, snowLikely, freezingRainLikely),
    detail: formatStoryDetail({ ...params, story: storyType, useSnow }),
  };
}

export function deconstructPop(input: RegimeInput): PopDeconstruction {
  const {
    window24h,
    rainMm,
    showersMm,
    capeJKg,
    pressureMslHpa,
    freezingRainLikely = false,
  } = input;
  const snowLikely =
    !freezingRainLikely &&
    (input.snowLikely ??
      ((window24h.snowIn.p50 ?? 0) >= 0.1 || (window24h.conditionalSnowIn.p50 ?? 0) >= 0.2));
  const startIdx =
    input.times && input.times.length > 0
      ? findCurrentHourIndex(input.times, {
          timezone: input.timezone,
          now: input.now,
          nowIso: input.nowIso,
        })
      : 0;

  const { label: pressureTrend, delta6hHpa: pressureDelta6hHpa } = classifyPressureTrend(
    pressureMslHpa,
    startIdx
  );

  const validCape = capeJKg
    .slice(startIdx, startIdx + 24)
    .filter((v): v is number => v !== null && !Number.isNaN(v));
  const peakCapeJKg = validCape.length > 0 ? Math.round(Math.max(...validCape)) : null;

  const { combined, convectiveSharePct } = summarizeHourlyPrecip(rainMm, showersMm, startIdx);

  const agreement = window24h.agreementPct;
  const regime = classifyPrecipRegime({
    agreement,
    combined,
    peakCapeJKg,
    convectiveSharePct,
    pressureTrend,
  });

  const outcome = buildStoryOutcome({
    agreement,
    condMedian: window24h.conditionalQpfIn.p50,
    condP90: window24h.conditionalQpfIn.p90,
    condSnowMedian: window24h.conditionalSnowIn.p50,
    condSnowP90: window24h.conditionalSnowIn.p90,
    regime,
    snowLikely,
    freezingRainLikely,
  });

  return {
    ...outcome,
    regime,
    convectiveSharePct,
    peakCapeJKg,
    pressureTrend,
    pressureDelta6hHpa,
  };
}
