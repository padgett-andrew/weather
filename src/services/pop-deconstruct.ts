import type { WindowAgreementSummary } from "./ensemble-stats";
import { findCurrentHourIndex, type TimeWindowOptions } from "./time-window";
import { round } from "./units";

export type PrecipRegime =
  | "dry"
  | "convective-popups"
  | "organized-convective"
  | "mixed-frontal"
  | "stratiform-synoptic"
  | "unknown";

export type PressureTrendLabel =
  | "falling-rapidly"
  | "falling"
  | "steady"
  | "rising"
  | "rising-rapidly"
  | "unknown";

export type ForecastStoryType =
  | "dry-high-confidence"
  | "boom-or-bust-miss"
  | "light-scattered-cells"
  | "widespread-light"
  | "widespread-significant"
  | "uncertain";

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
  const first = window.find((v): v is number => v !== null && !Number.isNaN(v));
  const last = [...window]
    .reverse()
    .find((v): v is number => v !== null && !Number.isNaN(v));

  if (first === undefined || last === undefined || window.length < 2) {
    return { label: "unknown", delta6hHpa: null };
  }

  const delta = round(last - first, 1);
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

function formatNaturalHeadline(
  storyType: "light-scattered-cells" | "widespread-significant" | "widespread-light",
  regime: PrecipRegime,
  snowLikely: boolean,
  freezingRainLikely: boolean
): string {
  if (freezingRainLikely) {
    if (storyType === "light-scattered-cells") return "Light freezing rain possible";
    if (storyType === "widespread-significant") return "Freezing rain likely";
    return "Light freezing rain likely";
  }

  if (storyType === "light-scattered-cells") {
    if (regime === "organized-convective") return "Isolated storms possible";
    if (regime === "convective-popups") return "Pop-up showers possible";
    if (regime === "mixed-frontal") {
      return snowLikely ? "Passing snow showers possible" : "Passing showers possible";
    }
    if (regime === "stratiform-synoptic") {
      return snowLikely ? "Light snow possible" : "Light rain possible";
    }
    return snowLikely ? "Light snow possible" : "Light showers possible";
  }

  if (storyType === "widespread-significant") {
    if (regime === "organized-convective") return "Storms likely";
    if (regime === "convective-popups") return "Showers and storms likely";
    if (regime === "mixed-frontal") {
      return snowLikely ? "Periods of snow likely" : "Periods of rain likely";
    }
    return snowLikely ? "Steady snow likely" : "Steady rain likely";
  }

  // widespread-light
  if (regime === "organized-convective") return "Storms likely";
  if (regime === "convective-popups") return "Pop-up showers likely";
  if (regime === "mixed-frontal") {
    return snowLikely ? "Passing snow showers likely" : "Passing showers likely";
  }
  return snowLikely ? "Light snow likely" : "Light rain likely";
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
      ((window24h.snowIn.p50 ?? 0) >= 0.1 ||
        (window24h.conditionalSnowIn.p50 ?? 0) >= 0.2));
  const startIdx =
    input.times && input.times.length > 0
      ? findCurrentHourIndex(input.times, {
          timezone: input.timezone,
          now: input.now,
          nowIso: input.nowIso,
        })
      : 0;

  const { label: pressureTrend, delta6hHpa: pressureDelta6hHpa } =
    classifyPressureTrend(pressureMslHpa, startIdx);

  const validCape = capeJKg
    .slice(startIdx, startIdx + 24)
    .filter((v): v is number => v !== null && !Number.isNaN(v));
  const peakCapeJKg =
    validCape.length > 0 ? Math.round(Math.max(...validCape)) : null;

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
    hasBreakdown && combined > 0.1
      ? Math.round((showerTotal / combined) * 100)
      : null;

  const agreement = window24h.agreementPct;
  const condMedian = window24h.conditionalQpfIn.p50;
  const condP90 = window24h.conditionalQpfIn.p90;

  let regime: PrecipRegime = "unknown";
  if (agreement !== null && agreement < 15 && combined < 0.25) {
    regime = "dry";
  } else if (
    (peakCapeJKg !== null && peakCapeJKg >= 1000) ||
    (convectiveSharePct !== null &&
      convectiveSharePct >= 60 &&
      (pressureTrend === "falling" || pressureTrend === "falling-rapidly"))
  ) {
    regime = "organized-convective";
  } else if (
    (convectiveSharePct !== null && convectiveSharePct >= 60) ||
    (peakCapeJKg !== null && peakCapeJKg >= 250)
  ) {
    regime = "convective-popups";
  } else if (convectiveSharePct !== null && convectiveSharePct >= 25) {
    regime = "mixed-frontal";
  } else if (agreement !== null && agreement >= 15) {
    regime = "stratiform-synoptic";
  }

  if (agreement === null) {
    return {
      storyType: "uncertain",
      headline: "Outlook unavailable",
      detail: "Ensemble totals haven’t loaded yet.",
      regime,
      convectiveSharePct,
      peakCapeJKg,
      pressureTrend,
      pressureDelta6hHpa,
    };
  }

  if (agreement < 15) {
    return {
      storyType: "dry-high-confidence",
      headline: "Dry next 24 hours",
      detail: "",
      regime,
      convectiveSharePct,
      peakCapeJKg,
      pressureTrend,
      pressureDelta6hHpa,
    };
  }

  if (agreement < 50 && condMedian !== null && condMedian >= 0.25) {
    return {
      storyType: "boom-or-bust-miss",
      headline: "Boom-or-bust storm track",
      detail: `Most runs miss the area, but wet scenarios bring ${formatCondRange(condMedian, condP90)}.`,
      regime,
      convectiveSharePct,
      peakCapeJKg,
      pressureTrend,
      pressureDelta6hHpa,
    };
  }

  if (agreement < 50) {
    return {
      storyType: "light-scattered-cells",
      headline: formatNaturalHeadline(
        "light-scattered-cells",
        regime,
        snowLikely,
        freezingRainLikely
      ),
      detail:
        condMedian !== null && condMedian >= 0.05
          ? `Only a minority of models turn wet, averaging around ${condMedian.toFixed(2)}".`
          : "Only a minority of models turn wet, with light amounts.",
      regime,
      convectiveSharePct,
      peakCapeJKg,
      pressureTrend,
      pressureDelta6hHpa,
    };
  }

  if (condMedian !== null && condMedian >= 0.35) {
    return {
      storyType: "widespread-significant",
      headline: formatNaturalHeadline(
        "widespread-significant",
        regime,
        snowLikely,
        freezingRainLikely
      ),
      detail: `Strong model agreement for ${formatCondRange(condMedian, condP90)} over the next 24 hours.`,
      regime,
      convectiveSharePct,
      peakCapeJKg,
      pressureTrend,
      pressureDelta6hHpa,
    };
  }

  return {
    storyType: "widespread-light",
    headline: formatNaturalHeadline(
      "widespread-light",
      regime,
      snowLikely,
      freezingRainLikely
    ),
    detail:
      condMedian !== null && condMedian >= 0.05
        ? `Most models agree on light amounts around ${condMedian.toFixed(2)}".`
        : "Most models agree on light amounts through tomorrow.",
    regime,
    convectiveSharePct,
    peakCapeJKg,
    pressureTrend,
    pressureDelta6hHpa,
  };
}
