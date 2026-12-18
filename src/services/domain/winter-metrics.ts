import type {
  HourlyThermalPoint,
  PTypeRisk,
  RefreezeRisk,
  WinterRealitySummary,
} from "@/lib/types/weather";
import { cmToIn, cToF, mmToIn, mToFt, round } from "./units";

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
  if ((temp2mF > 31 && temp2mF <= 36) || (temp850C !== null && temp850C > -2 && temp850C <= 1)) {
    return "mixed-rain-snow";
  }

  if (temp2mF <= 32 && (temp850C === null || temp850C <= -2)) {
    return "all-snow";
  }

  return "all-rain";
}

function computeEstimatedSlr(
  totalSnowIn: number,
  totalPrecipIn: number,
  snowWeighted850Sum: number,
  snowWeightTotal: number
): { estimatedSlr: number | null; slrSource: WinterRealitySummary["slrSource"] } {
  if (totalSnowIn >= 0.2 && totalPrecipIn >= 0.03) {
    return {
      estimatedSlr: round(Math.min(30, Math.max(4, totalSnowIn / totalPrecipIn)), 1),
      slrSource: "model-ratio",
    };
  }
  if (snowWeightTotal > 0) {
    const thermalSlr = estimateSlrFrom850Temp(snowWeighted850Sum / snowWeightTotal);
    if (thermalSlr !== null) {
      return { estimatedSlr: thermalSlr, slrSource: "thermal-estimate" };
    }
  }
  return { estimatedSlr: null, slrSource: "none" };
}

function determineDominantPType(
  wetTypes: readonly PTypeRisk[],
  rainSnowLineRisk: boolean
): PTypeRisk {
  if (wetTypes.includes("freezing-rain-risk")) return "freezing-rain-risk";
  if (rainSnowLineRisk) return "mixed-rain-snow";
  if (wetTypes.includes("all-snow")) return "all-snow";
  if (wetTypes.includes("all-rain")) return "all-rain";
  return "dry";
}

function isWetSurfaceRisk(pTypeRisk: PTypeRisk): boolean {
  return (
    pTypeRisk === "all-rain" ||
    pTypeRisk === "mixed-rain-snow" ||
    pTypeRisk === "freezing-rain-risk"
  );
}

function detectRefreezeRisk(hourly: readonly HourlyThermalPoint[]): {
  refreezeRisk: RefreezeRisk;
  refreezeReason: string | null;
} {
  let refreezeRisk: RefreezeRisk = "none";
  let refreezeReason: string | null = null;

  for (let i = 0; i < hourly.length; i++) {
    const h = hourly[i];
    if (!h || !isWetSurfaceRisk(h.pTypeRisk)) continue;

    const end = Math.min(hourly.length, i + 13);
    for (let j = i + 1; j < end; j++) {
      const futureTemp = hourly[j]?.temp2mF ?? null;
      if (futureTemp === null) continue;
      if (futureTemp <= 30) {
        return {
          refreezeRisk: "high",
          refreezeReason: `Temps drop to ${Math.round(futureTemp)}° within ${j - i}h after wet weather — black-ice risk.`,
        };
      }
      if (futureTemp <= 32 && refreezeRisk === "none") {
        refreezeRisk = "watch";
        refreezeReason = `Temps near freezing (${Math.round(futureTemp)}°) within ${j - i}h after wet weather.`;
      }
    }
  }

  return { refreezeRisk, refreezeReason };
}

interface ThermalAccumulators {
  readonly hourly: HourlyThermalPoint[];
  readonly valid850: number[];
  readonly validFzl: number[];
  readonly wetTypes: PTypeRisk[];
  totalPrecipIn: number;
  totalSnowIn: number;
  snowWeighted850Sum: number;
  snowWeightTotal: number;
}

function accumulateThermalHour(
  acc: ThermalAccumulators,
  validTime: string,
  input: ThermalSeriesInput,
  i: number
): void {
  const temp2mF = cToF(input.temp2mC[i]);
  const t850 = input.temp850C[i] ?? null;
  const fzlFt = mToFt(input.freezingLevelM[i]);
  const precipIn = mmToIn(input.precipMm[i]);
  const snowIn = cmToIn(input.snowfallCm[i]);

  if (t850 !== null && !Number.isNaN(t850)) acc.valid850.push(t850);
  if (fzlFt !== null) acc.validFzl.push(fzlFt);
  if (precipIn !== null) acc.totalPrecipIn += precipIn;
  if (snowIn !== null) acc.totalSnowIn += snowIn;

  const pTypeRisk = classifyPType(temp2mF, t850, precipIn, snowIn);
  if (pTypeRisk !== "dry" && pTypeRisk !== "unknown") {
    acc.wetTypes.push(pTypeRisk);
    const isSnowy = pTypeRisk === "all-snow" || pTypeRisk === "mixed-rain-snow";
    if (isSnowy && t850 !== null && precipIn !== null && precipIn > 0) {
      acc.snowWeighted850Sum += t850 * precipIn;
      acc.snowWeightTotal += precipIn;
    }
  }

  acc.hourly.push({
    validTime,
    temp2mF,
    temp850C: t850 !== null ? round(t850, 1) : null,
    freezingLevelFt: fzlFt,
    precipIn,
    snowIn,
    pTypeRisk,
  });
}

export function analyzeWinterReality(
  input: ThermalSeriesInput,
  windowHours = 48
): WinterRealitySummary {
  const count = Math.min(windowHours, input.times.length);
  const acc: ThermalAccumulators = {
    hourly: [],
    valid850: [],
    validFzl: [],
    wetTypes: [],
    totalPrecipIn: 0,
    totalSnowIn: 0,
    snowWeighted850Sum: 0,
    snowWeightTotal: 0,
  };

  for (let i = 0; i < count; i++) {
    const validTime = input.times[i];
    if (validTime !== undefined) accumulateThermalHour(acc, validTime, input, i);
  }

  const { estimatedSlr, slrSource } = computeEstimatedSlr(
    acc.totalSnowIn,
    acc.totalPrecipIn,
    acc.snowWeighted850Sum,
    acc.snowWeightTotal
  );
  const rainSnowLineRisk =
    acc.wetTypes.includes("mixed-rain-snow") ||
    acc.wetTypes.includes("freezing-rain-risk") ||
    (acc.wetTypes.includes("all-snow") && acc.wetTypes.includes("all-rain"));
  const dominantPType = determineDominantPType(acc.wetTypes, rainSnowLineRisk);
  const { refreezeRisk, refreezeReason } = detectRefreezeRisk(acc.hourly);

  return {
    estimatedSlr,
    slrSource,
    minTemp850C: acc.valid850.length > 0 ? round(Math.min(...acc.valid850), 1) : null,
    maxTemp850C: acc.valid850.length > 0 ? round(Math.max(...acc.valid850), 1) : null,
    minFreezingLevelFt: acc.validFzl.length > 0 ? Math.min(...acc.validFzl) : null,
    rainSnowLineRisk,
    dominantPType,
    refreezeRisk,
    refreezeReason,
    hourly: acc.hourly,
  };
}

/**
 * Returns true when vertical thermal profile / winter signals are relevant:
 * active winter precipitation type, snow, refreeze/black-ice risk, or measurable
 * precipitation occurring in a near-freezing atmospheric column.
 * Dry cold days return false so Models avoids showing empty snow-ratio tiles.
 */
export function shouldShowThermalProfile(winter: WinterRealitySummary | null): boolean {
  if (!winter) return false;
  if (winter.estimatedSlr !== null || winter.rainSnowLineRisk || winter.refreezeRisk !== "none") {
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
