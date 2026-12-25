import type { SemanticTone } from "@/lib/types/weather";
import { convertTempDeltaFromF, type TempUnit } from "@/lib/units-preference";
import type { ModelConsensusSummary } from "@/services/domain/nuance-synthesis";

export const HERO_RING_STROKE: Record<SemanticTone, string> = {
  accent: "var(--pd-color-accent-solid)",
  sage: "var(--pd-color-sage-solid)",
  teal: "var(--pd-color-teal-solid)",
  amber: "var(--pd-color-amber-solid)",
  violet: "var(--pd-color-violet-solid)",
  rose: "var(--pd-color-rose-solid)",
  neutral: "var(--pd-color-muted)",
};

export const AQI_TEXT_TONE: Record<SemanticTone, string> = {
  accent: "text-accent-bright",
  sage: "text-sage-bright",
  teal: "text-teal-bright",
  amber: "text-amber-bright",
  violet: "text-violet-bright",
  rose: "text-rose-bright",
  neutral: "text-text",
};

export function inferWmoFromDescription(text: string | null | undefined): number | null {
  if (!text) return null;
  const s = text.toLowerCase();
  if (s.includes("thunder") || s.includes("storm")) return 95;
  if (s.includes("freezing") || s.includes("sleet") || s.includes("ice")) return 66;
  if (s.includes("snow") || s.includes("flurr") || s.includes("blizzard")) return 71;
  if (s.includes("drizzle")) return 51;
  if (s.includes("rain") || s.includes("shower")) return 61;
  if (s.includes("fog") || s.includes("mist") || s.includes("haze")) return 45;
  if (s.includes("overcast") || s.includes("mostly cloudy")) return 3;
  if (s.includes("partly") || s.includes("few clouds") || s.includes("scattered")) return 2;
  if (
    s.includes("mostly clear") ||
    s.includes("clear") ||
    s.includes("fair") ||
    s.includes("sunny")
  ) {
    return 0;
  }
  return null;
}

export function formatConfidenceValue(mc: ModelConsensusSummary, loading: boolean): string {
  if (mc.activeCount === 0) return loading ? "Loading" : "—";
  if (mc.label === "High agreement") return "High";
  if (mc.label === "Low agreement") return "Low";
  return mc.label;
}

export function formatModelSpreadSub(mc: ModelConsensusSummary, unit: TempUnit): string | null {
  if (mc.activeCount < 2) return null;
  const snowSpread = mc.snowSpreadIn ?? null;
  if (snowSpread !== null && snowSpread >= 2) {
    const fmt =
      Math.abs(snowSpread - Math.round(snowSpread)) < 0.05
        ? `${Math.round(snowSpread)}`
        : snowSpread.toFixed(1);
    return `${fmt}" snow spread`;
  }
  const hasQpf = mc.qpfSpreadIn !== null && mc.qpfSpreadIn >= 0.1;
  const scaledTempSpread = convertTempDeltaFromF(mc.tempSpreadF, unit);
  if (scaledTempSpread !== null && !hasQpf) {
    const rounded = Math.round(scaledTempSpread);
    if (rounded === 0) return "Models agree on high";
    if (mc.label === "Low agreement") return `Models ${rounded}° apart`;
    return `Models within ${rounded}°`;
  }
  const parts: string[] = [];
  if (scaledTempSpread !== null) parts.push(`${Math.round(scaledTempSpread)}°`);
  if (hasQpf) parts.push(`${mc.qpfSpreadIn!.toFixed(2)}"`);
  return parts.length > 0 ? `${parts.join(" · ")} spread` : null;
}
