import type { WindowAgreementSummary } from "./ensemble-stats";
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

export interface RegimeInput {
  readonly window24h: WindowAgreementSummary;
  readonly rainMm: readonly (number | null)[];
  readonly showersMm: readonly (number | null)[];
  readonly capeJKg: readonly (number | null)[];
  readonly pressureMslHpa: readonly (number | null)[];
}

export function classifyPressureTrend(
  pressureMslHpa: readonly (number | null)[]
): { label: PressureTrendLabel; delta6hHpa: number | null } {
  const window = pressureMslHpa.slice(0, 7);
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

export function deconstructPop(input: RegimeInput): PopDeconstruction {
  const { window24h, rainMm, showersMm, capeJKg, pressureMslHpa } = input;
  const { label: pressureTrend, delta6hHpa: pressureDelta6hHpa } =
    classifyPressureTrend(pressureMslHpa);

  const validCape = capeJKg
    .slice(0, 24)
    .filter((v): v is number => v !== null && !Number.isNaN(v));
  const peakCapeJKg =
    validCape.length > 0 ? Math.round(Math.max(...validCape)) : null;

  let rainTotal = 0;
  let showerTotal = 0;
  let hasBreakdown = false;
  for (let i = 0; i < Math.min(24, Math.max(rainMm.length, showersMm.length)); i++) {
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
  if (agreement !== null && agreement < 10 && combined < 0.25) {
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
  } else if (agreement !== null && agreement >= 10) {
    regime = "stratiform-synoptic";
  }

  if (agreement === null) {
    return {
      storyType: "uncertain",
      headline: "Ensemble precipitation data unavailable",
      detail: "Waiting on ensemble member totals to separate coverage from intensity.",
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
      headline: "High-confidence dry window",
      detail: `Only ${agreement}% of ${window24h.validMembers} ensemble members produce measurable precipitation over the next 24h.`,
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
      headline: "Low-probability, high-impact track uncertainty",
      detail: `${agreement}% of members hit the area, but wet members average ${condMedian.toFixed(2)}" (P90 ${condP90?.toFixed(2) ?? "—"}"): a storm track shift could mean either a miss or a solid soaking.`,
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
      headline: "Scattered light showers / isolated cells",
      detail: `${agreement}% of members produce measurable precip, and even wet members stay light (median ${condMedian?.toFixed(2) ?? "0.00"}").`,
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
      headline: "High-agreement significant precipitation event",
      detail: `${agreement}% of ${window24h.validMembers} ensemble members bring measurable precip (wet-member median ${condMedian.toFixed(2)}", P90 ${condP90?.toFixed(2) ?? "—"}).`,
      regime,
      convectiveSharePct,
      peakCapeJKg,
      pressureTrend,
      pressureDelta6hHpa,
    };
  }

  return {
    storyType: "widespread-light",
    headline: "Widespread light precipitation likely",
    detail: `${agreement}% of members agree on measurable precip, though totals remain modest (wet-member median ${condMedian?.toFixed(2) ?? "0.00"}").`,
    regime,
    convectiveSharePct,
    peakCapeJKg,
    pressureTrend,
    pressureDelta6hHpa,
  };
}
