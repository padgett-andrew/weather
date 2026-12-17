import { cToF, cmToIn, mToFt, mmToIn, round } from "./units";

export type PTypeRisk =
  | "dry"
  | "all-snow"
  | "mixed-rain-snow"
  | "freezing-rain-risk"
  | "all-rain"
  | "unknown";

export type RefreezeRisk = "none" | "watch" | "high";

export interface HourlyThermalPoint {
  readonly validTime: string;
  readonly temp2mF: number | null;
  readonly temp850C: number | null;
  readonly freezingLevelFt: number | null;
  readonly precipIn: number | null;
  readonly snowIn: number | null;
  readonly pTypeRisk: PTypeRisk;
}

export interface WinterRealitySummary {
  /** Implied SLR (e.g. 12.5 means 12.5:1) from model snow/QPF or 850 hPa thermal estimate */
  readonly estimatedSlr: number | null;
  readonly slrSource: "model-ratio" | "thermal-estimate" | "none";
  readonly minTemp850C: number | null;
  readonly maxTemp850C: number | null;
  readonly minFreezingLevelFt: number | null;
  readonly rainSnowLineRisk: boolean;
  readonly dominantPType: PTypeRisk;
  readonly refreezeRisk: RefreezeRisk;
  readonly refreezeReason: string | null;
  readonly hourly: readonly HourlyThermalPoint[];
}

export interface ThermalSeriesInput {
  readonly times: readonly string[];
  readonly temp2mC: readonly (number | null)[];
  readonly temp850C: readonly (number | null)[];
  readonly freezingLevelM: readonly (number | null)[];
  readonly precipMm: readonly (number | null)[];
  readonly snowfallCm: readonly (number | null)[];
}

/**
 * Estimates Snow-to-Liquid Ratio (SLR) from 850 hPa temperature (°C)
 * using a standard Upper Midwest climatological curve (wet ~7:1 near 0°C,
 * classic ~12:1 near -6°C, dendritic fluffy ~18:1 near -14°C).
 */
export function estimateSlrFrom850Temp(temp850C: number | null): number | null {
  if (temp850C === null || Number.isNaN(temp850C)) return null;
  if (temp850C > 1.5) return null;
  if (temp850C >= -1) return 7;
  if (temp850C >= -4) return 10;
  if (temp850C >= -8) return 12;
  if (temp850C >= -12) return 15;
  if (temp850C >= -18) return 18;
  return 14; // Very cold air (< -18°C) shifts below dendritic growth zone -> finer plates
}

export function classifyPType(
  temp2mF: number | null,
  temp850C: number | null,
  precipIn: number | null,
  snowIn: number | null
): PTypeRisk {
  if (precipIn === null && snowIn === null) return "unknown";
  const hasPrecip = (precipIn ?? 0) >= 0.01 || (snowIn ?? 0) >= 0.05;
  if (!hasPrecip) return "dry";
  if (temp2mF === null) return "unknown";

  // Warm nose aloft (850 hPa > +0.5°C) over sub-freezing surface => freezing rain / sleet risk
  if (temp2mF <= 32 && temp850C !== null && temp850C > 0.5) {
    return "freezing-rain-risk";
  }

  // Marginal surface (31–36°F) or marginal 850 hPa (-2 to +1°C) => rain/snow mix risk
  if (
    (temp2mF > 31 && temp2mF <= 36) ||
    (temp850C !== null && temp850C > -2 && temp850C <= 1)
  ) {
    return "mixed-rain-snow";
  }

  if (temp2mF <= 32 && (temp850C === null || temp850C <= -2)) {
    return "all-snow";
  }

  return "all-rain";
}

export function analyzeWinterReality(
  input: ThermalSeriesInput,
  windowHours = 48
): WinterRealitySummary {
  const count = Math.min(windowHours, input.times.length);
  const hourly: HourlyThermalPoint[] = [];

  let totalPrecipIn = 0;
  let totalSnowIn = 0;
  let snowWeighted850Sum = 0;
  let snowWeightTotal = 0;

  const valid850: number[] = [];
  const validFzl: number[] = [];
  const wetTypes: PTypeRisk[] = [];

  for (let i = 0; i < count; i++) {
    const temp2mF = cToF(input.temp2mC[i]);
    const t850 = input.temp850C[i] ?? null;
    const fzlFt = mToFt(input.freezingLevelM[i]);
    const precipIn = mmToIn(input.precipMm[i]);
    const snowIn = cmToIn(input.snowfallCm[i]);

    if (t850 !== null && !Number.isNaN(t850)) valid850.push(t850);
    if (fzlFt !== null) validFzl.push(fzlFt);

    if (precipIn !== null) totalPrecipIn += precipIn;
    if (snowIn !== null) totalSnowIn += snowIn;

    const pTypeRisk = classifyPType(temp2mF, t850, precipIn, snowIn);
    if (pTypeRisk !== "dry" && pTypeRisk !== "unknown") {
      wetTypes.push(pTypeRisk);
      if (
        (pTypeRisk === "all-snow" || pTypeRisk === "mixed-rain-snow") &&
        t850 !== null &&
        precipIn !== null &&
        precipIn > 0
      ) {
        snowWeighted850Sum += t850 * precipIn;
        snowWeightTotal += precipIn;
      }
    }

    hourly.push({
      validTime: input.times[i],
      temp2mF,
      temp850C: t850 !== null ? round(t850, 1) : null,
      freezingLevelFt: fzlFt,
      precipIn,
      snowIn,
      pTypeRisk,
    });
  }

  // Determine SLR
  let estimatedSlr: number | null = null;
  let slrSource: WinterRealitySummary["slrSource"] = "none";
  if (totalSnowIn >= 0.2 && totalPrecipIn >= 0.03) {
    estimatedSlr = round(Math.min(30, Math.max(4, totalSnowIn / totalPrecipIn)), 1);
    slrSource = "model-ratio";
  } else if (snowWeightTotal > 0) {
    const weighted850 = snowWeighted850Sum / snowWeightTotal;
    const thermalSlr = estimateSlrFrom850Temp(weighted850);
    if (thermalSlr !== null) {
      estimatedSlr = thermalSlr;
      slrSource = "thermal-estimate";
    }
  }

  const rainSnowLineRisk =
    wetTypes.includes("mixed-rain-snow") ||
    wetTypes.includes("freezing-rain-risk") ||
    (wetTypes.includes("all-snow") && wetTypes.includes("all-rain"));

  let dominantPType: PTypeRisk = "dry";
  if (wetTypes.includes("freezing-rain-risk")) {
    dominantPType = "freezing-rain-risk";
  } else if (rainSnowLineRisk) {
    dominantPType = "mixed-rain-snow";
  } else if (wetTypes.includes("all-snow")) {
    dominantPType = "all-snow";
  } else if (wetTypes.includes("all-rain")) {
    dominantPType = "all-rain";
  }

  // Refreeze / flash-freeze detection: liquid/mixed precip (or temps > 34°F with snow)
  // followed within 12h by sub-freezing surface temps (<= 30°F = high, <= 32°F = watch).
  let refreezeRisk: RefreezeRisk = "none";
  let refreezeReason: string | null = null;
  for (let i = 0; i < hourly.length; i++) {
    const h = hourly[i];
    const wetSurface =
      h.pTypeRisk === "all-rain" ||
      h.pTypeRisk === "mixed-rain-snow" ||
      h.pTypeRisk === "freezing-rain-risk";
    if (!wetSurface) continue;

    for (let j = i + 1; j < Math.min(hourly.length, i + 13); j++) {
      const futureTemp = hourly[j].temp2mF;
      if (futureTemp !== null && futureTemp <= 30) {
        refreezeRisk = "high";
        refreezeReason = `Temps drop to ${Math.round(futureTemp)}° within ${j - i}h after wet weather — black-ice risk.`;
        break;
      }
      if (futureTemp !== null && futureTemp <= 32 && refreezeRisk === "none") {
        refreezeRisk = "watch";
        refreezeReason = `Temps near freezing (${Math.round(futureTemp)}°) within ${j - i}h after wet weather.`;
      }
    }
    if (refreezeRisk === "high") break;
  }

  return {
    estimatedSlr,
    slrSource,
    minTemp850C: valid850.length > 0 ? round(Math.min(...valid850), 1) : null,
    maxTemp850C: valid850.length > 0 ? round(Math.max(...valid850), 1) : null,
    minFreezingLevelFt: validFzl.length > 0 ? Math.min(...validFzl) : null,
    rainSnowLineRisk,
    dominantPType,
    refreezeRisk,
    refreezeReason,
    hourly,
  };
}

/**
 * Returns true when vertical thermal profile / winter signals are relevant:
 * active winter precipitation type, snow, refreeze/black-ice risk, or measurable
 * precipitation occurring in a near-freezing atmospheric column.
 * Dry cold days return false so Models avoids showing empty snow-ratio tiles.
 */
export function shouldShowThermalProfile(
  winter: WinterRealitySummary | null
): boolean {
  if (!winter) return false;
  if (
    winter.estimatedSlr !== null ||
    winter.rainSnowLineRisk ||
    winter.refreezeRisk !== "none"
  ) {
    return true;
  }
  if (
    winter.dominantPType === "all-snow" ||
    winter.dominantPType === "mixed-rain-snow" ||
    winter.dominantPType === "freezing-rain-risk"
  ) {
    return true;
  }
  return winter.hourly.some((h) => {
    if ((h.snowIn ?? 0) > 0) return true;
    const hasPrecip = (h.precipIn ?? 0) >= 0.01;
    if (!hasPrecip) return false;
    return (
      (h.temp2mF !== null && h.temp2mF <= 38) ||
      (h.temp850C !== null && h.temp850C <= 2) ||
      (h.freezingLevelFt !== null && h.freezingLevelFt <= 4500)
    );
  });
}

