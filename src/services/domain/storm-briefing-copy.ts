import type { WpcPointOdds } from "@/lib/types/dashboard";
import type {
  ActiveAlert,
  DailyForecastPoint,
  NwsGridpointSnowSummary,
  SnowExceedanceOdds,
  WinterRealitySummary,
} from "@/lib/types/weather";
import { round } from "./units";

export interface StormMetrics {
  readonly timeZone: string;
  readonly winterAlerts: readonly ActiveAlert[];
  readonly nwsSnow: NwsGridpointSnowSummary | null;
  readonly nwsSnowIn: number | null;
  readonly nwsIceIn: number | null;
  readonly snowP10In: number | null;
  readonly snowP50In: number | null;
  readonly snowP90In: number | null;
  readonly snowExceedance: SnowExceedanceOdds | null;
  readonly pointOdds: WpcPointOdds | null;
  readonly nearDaily: readonly DailyForecastPoint[];
  readonly maxDailySnow: number | null;
}

function fmtSnow(inches: number): string {
  const r = round(Math.max(0, inches), 1);
  if (r < 0.05) return "0";
  if (r < 1) return r.toFixed(1);
  return Math.abs(r - Math.round(r)) < 0.05 ? String(Math.round(r)) : r.toFixed(1);
}

export function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

export function finiteNums(vals: readonly (number | null | undefined)[]): number[] {
  return vals.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
}

export function buildExceedanceText(
  odds: WpcPointOdds | null,
  ex: SnowExceedanceOdds | null
): string | null {
  if (odds?.snow4PctRange || odds?.snow8PctRange) {
    const parts = [
      odds.snow4PctRange ? `${odds.snow4PctRange} chance of 4"+ snow` : null,
      odds.snow8PctRange ? `${odds.snow8PctRange} for 8"+` : null,
      odds.snow12PctRange ? `${odds.snow12PctRange} for 12"+` : null,
    ].filter(Boolean);
    return `NOAA odds: ${parts.join(", ")}.`;
  }
  if (odds?.ice025PctRange) return `NOAA odds: ${odds.ice025PctRange} chance of 0.25"+ ice.`;
  if (!ex) return null;
  if (ex.ge4Pct >= 15) {
    return `${ex.ge4Pct}% chance of 4"+ snow${ex.ge8Pct >= 10 ? `, ${ex.ge8Pct}% for 8"+` : ""}.`;
  }
  if (ex.ge1Pct >= 20) {
    return `${ex.ge1Pct}% chance of 1"+ snow${ex.ge2Pct >= 15 ? `, ${ex.ge2Pct}% for 2"+` : ""}.`;
  }
  return null;
}

export function buildUncertaintyText(
  models: readonly { readonly label: string; readonly snowIn: number }[],
  ensSpreadIn: number | null,
  mixRisk: boolean
): string {
  const mixTail = mixRisk ? " and a nearby rain/snow line could swing totals sharply" : "";
  if (models.length >= 2) {
    const lo = models[0]!;
    const hi = models[models.length - 1]!;
    const spread = round(hi.snowIn - lo.snowIn, 1);
    if (spread >= 3.5) {
      return `Storm track is still shifting — models span from ${lo.label} (${fmtSnow(lo.snowIn)}") to ${hi.label} (${fmtSnow(hi.snowIn)}")${mixTail}.`;
    }
    if (spread >= 1.5) {
      return `Moderate spread across models (${lo.label} ${fmtSnow(lo.snowIn)}" to ${hi.label} ${fmtSnow(hi.snowIn)}")${mixTail}; exact band placement is still settling.`;
    }
    return `Models are closely aligned around ${fmtSnow(lo.snowIn)}"–${fmtSnow(hi.snowIn)}" snow${mixTail}.`;
  }
  if (ensSpreadIn !== null && ensSpreadIn >= 4) {
    return `Wide model spread means small track shifts could noticeably change snowfall totals${mixTail}.`;
  }
  return mixRisk
    ? "A nearby rain/snow line makes final snow totals sensitive to small temperature shifts."
    : "Monitor upcoming updates as higher-resolution runs come into range.";
}

function describePostStormCold(
  m: StormMetrics,
  winter: WinterRealitySummary | null,
  peakDayDate: string | null
): string | null {
  const coldDays = peakDayDate ? m.nearDaily.filter((d) => d.date >= peakDayDate) : m.nearDaily;
  const mins = finiteNums(coldDays.map((d) => d.tempMinF));
  const coldest = mins.length > 0 ? Math.min(...mins) : null;
  if (coldest !== null && coldest <= 18) {
    return peakDayDate
      ? `temperatures drop near ${Math.round(coldest)}° behind the storm`
      : `temperatures drop near ${Math.round(coldest)}°`;
  }
  return winter?.refreezeRisk === "high"
    ? "falling temperatures raise slick-road and refreeze risk"
    : null;
}

export function buildImpactsText(
  m: StormMetrics,
  winter: WinterRealitySummary | null,
  peakDayDate: string | null,
  iceOnly: boolean
): string | null {
  const items: string[] = [];
  const hasMeaningfulSnow =
    !iceOnly &&
    ((m.nwsSnowIn ?? 0) >= 0.5 || (m.snowP90In ?? 0) >= 1.0 || (m.maxDailySnow ?? 0) >= 0.5);
  const gusts = finiteNums(m.nearDaily.map((d) => d.windGustMaxMph));
  if (gusts.length > 0 && Math.max(...gusts) >= 25) {
    const maxGust = Math.round(Math.max(...gusts));
    items.push(
      hasMeaningfulSnow
        ? `gusts up to ${maxGust} mph could cause blowing snow and slick travel`
        : `gusts up to ${maxGust} mph could worsen slick travel`
    );
  }
  const hasIce =
    winter?.dominantPType === "freezing-rain-risk" ||
    (m.nwsIceIn ?? 0) >= 0.05 ||
    Boolean(m.pointOdds?.ice025PctRange);
  if (hasIce) items.push("freezing rain or icing could create hazardous roads");
  const coldNote = describePostStormCold(m, winter, peakDayDate);
  if (coldNote) items.push(coldNote);
  return items.length > 0 ? `${capitalize(items.join("; "))}.` : null;
}

export function formatSnowRangeText(
  m: StormMetrics,
  minIn: number | null,
  maxIn: number | null,
  ice: boolean
): string {
  if (!ice && m.snowP50In !== null && m.snowP90In !== null && m.snowP90In >= 0.2) {
    const lo = Math.min(m.snowP10In ?? 0, m.snowP50In);
    const hi = Math.max(m.snowP90In, m.snowP50In);
    return `Low ${fmtSnow(lo)}" · Likely ${fmtSnow(m.snowP50In)}" · High ${fmtSnow(hi)}" snow`;
  }
  if (m.nwsSnowIn !== null && m.nwsSnowIn >= 0.1) {
    return `Around ${fmtSnow(m.nwsSnowIn)}" snow expected`;
  }
  if (!ice && minIn !== null && maxIn !== null && maxIn >= 0.1) {
    return `Models range from ${fmtSnow(minIn)}" to ${fmtSnow(maxIn)}" snow`;
  }
  if (m.maxDailySnow !== null && m.maxDailySnow >= 0.1) {
    return `Around ${fmtSnow(m.maxDailySnow)}" snow expected`;
  }
  return ice
    ? `Freezing rain potential (${(m.nwsIceIn ?? 0).toFixed(2)}" ice)`
    : "Wintry precipitation expected";
}

export function formatNwsOfficialText(m: StormMetrics): string | null {
  if (m.nwsSnowIn !== null && m.nwsSnowIn >= 0.1) {
    const liq = m.nwsSnow?.totalQpf96hIn
      ? ` (from ${m.nwsSnow.totalQpf96hIn.toFixed(2)}" liquid)`
      : "";
    const ice = m.nwsIceIn && m.nwsIceIn >= 0.05 ? ` plus ${m.nwsIceIn.toFixed(2)}" ice` : "";
    return `Official NWS forecast: ~${fmtSnow(m.nwsSnowIn)}" snow${liq}${ice}.`;
  }
  return m.nwsIceIn !== null && m.nwsIceIn >= 0.05
    ? `Official NWS forecast: ~${m.nwsIceIn.toFixed(2)}" ice accumulation.`
    : null;
}

export function buildHeadline(
  m: StormMetrics,
  tone: "advisory" | "watch" | "warning",
  peakDay: string | null,
  wide: boolean,
  ice: boolean
): string {
  const topAlert = m.winterAlerts[0]?.event;
  if (topAlert) return peakDay ? `${topAlert} for ${peakDay}` : topAlert;
  if (ice)
    return peakDay
      ? `Freezing rain and icing risk ${peakDay}`
      : "Freezing rain and icing risk ahead";
  if (tone !== "advisory") {
    if (wide)
      return peakDay ? `Uncertain winter storm for ${peakDay}` : "Uncertain winter storm ahead";
    return peakDay ? `Winter storm expected ${peakDay}` : "Winter storm expected ahead";
  }
  return peakDay ? `Accumulating snow possible ${peakDay}` : "Accumulating snow possible ahead";
}
