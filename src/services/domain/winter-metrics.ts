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
  if (temp850C === null || !Number.isFinite(temp850C)) return null;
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
  if (temp2mF === null || !Number.isFinite(temp2mF)) return "unknown";

  const hasValid850 = temp850C !== null && Number.isFinite(temp850C);

  // Warm nose aloft (850 hPa > +0.5°C) over sub-freezing surface => freezing rain / sleet risk
  if (temp2mF <= 32 && hasValid850 && temp850C > 0.5) {
    return "freezing-rain-risk";
  }

  // Marginal surface (31–36°F) or cool surface (<=40°F) with marginal 850 hPa (-2 to +1°C) => mix risk
  const marginalSurface = temp2mF > 31 && temp2mF <= 36 && (!hasValid850 || temp850C <= 2);
  const marginalAloft = temp2mF <= 40 && hasValid850 && temp850C > -2 && temp850C <= 1;
  if (marginalSurface || marginalAloft) {
    return "mixed-rain-snow";
  }

  if (temp2mF <= 32 && (!hasValid850 || temp850C <= -2)) {
    return "all-snow";
  }

  return "all-rain";
}

function computeEstimatedSlr(
  snowHoursSnowCm: number,
  snowHoursPrecipMm: number,
  snowWeighted850Sum: number,
  snowWeightTotalMm: number
): { estimatedSlr: number | null; slrSource: WinterRealitySummary["slrSource"] } {
  const snowIn = snowHoursSnowCm / 2.54;
  const liquidIn = snowHoursPrecipMm / 25.4;
  const mean850C = snowWeightTotalMm > 0 ? snowWeighted850Sum / snowWeightTotalMm : null;
  if (snowIn >= 0.2 && liquidIn >= 0.03) {
    const modelRatio = round(Math.min(30, Math.max(4, snowIn / liquidIn)), 1);
    const isSyntheticFlatSeven =
      modelRatio >= 6.5 && modelRatio <= 7.5 && mean850C !== null && mean850C <= -6;
    if (!isSyntheticFlatSeven) {
      return { estimatedSlr: modelRatio, slrSource: "model-ratio" };
    }
  }
  if (mean850C !== null) {
    const thermalSlr = estimateSlrFrom850Temp(mean850C);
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
  snowHoursPrecipMm: number;
  snowHoursSnowCm: number;
  snowWeighted850Sum: number;
  snowWeightTotalMm: number;
  totalPrecipMm: number;
  hasPrecipData: boolean;
  totalSnowCm: number;
  hasSnowData: boolean;
  peakSnowRateInPerHr: number | null;
  peakSnowTime: string | null;
}

function finiteOrNull(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function recordSnowAccumulation(
  acc: ThermalAccumulators,
  pTypeRisk: PTypeRisk,
  t850: number | null,
  precipMm: number | null,
  snowCm: number | null
): void {
  const isSnowHour =
    pTypeRisk === "all-snow" || pTypeRisk === "mixed-rain-snow" || (snowCm !== null && snowCm > 0);
  if (!isSnowHour) return;
  if (precipMm !== null && precipMm > 0) {
    acc.snowHoursPrecipMm += precipMm;
    if (t850 !== null) {
      acc.snowWeighted850Sum += t850 * precipMm;
      acc.snowWeightTotalMm += precipMm;
    }
  }
  if (snowCm !== null && snowCm > 0) {
    acc.snowHoursSnowCm += snowCm;
  }
}

function accumulateThermalHour(
  acc: ThermalAccumulators,
  validTime: string,
  input: ThermalSeriesInput,
  i: number
): void {
  const temp2mF = cToF(input.temp2mC[i]);
  const t850 = finiteOrNull(input.temp850C[i]);
  const fzlFt = mToFt(input.freezingLevelM[i]);
  const validPrecipMm = finiteOrNull(input.precipMm[i]);
  const validSnowCm = finiteOrNull(input.snowfallCm[i]);

  if (t850 !== null) acc.valid850.push(t850);
  if (fzlFt !== null) acc.validFzl.push(fzlFt);
  if (validPrecipMm !== null) {
    acc.totalPrecipMm += Math.max(0, validPrecipMm);
    acc.hasPrecipData = true;
  }
  if (validSnowCm !== null) {
    acc.totalSnowCm += Math.max(0, validSnowCm);
    acc.hasSnowData = true;
  }

  const pTypeRisk = classifyPType(
    temp2mF,
    t850,
    validPrecipMm !== null ? validPrecipMm / 25.4 : null,
    validSnowCm !== null ? validSnowCm / 2.54 : null
  );
  if (pTypeRisk !== "dry" && pTypeRisk !== "unknown") acc.wetTypes.push(pTypeRisk);
  recordSnowAccumulation(acc, pTypeRisk, t850, validPrecipMm, validSnowCm);

  const snowIn = cmToIn(validSnowCm);
  if (
    snowIn !== null &&
    snowIn > 0 &&
    (acc.peakSnowRateInPerHr === null || snowIn > acc.peakSnowRateInPerHr)
  ) {
    acc.peakSnowRateInPerHr = snowIn;
    acc.peakSnowTime = validTime;
  }

  acc.hourly.push({
    validTime,
    temp2mF,
    temp850C: t850 !== null ? round(t850, 1) : null,
    freezingLevelFt: fzlFt,
    precipIn: mmToIn(validPrecipMm),
    snowIn,
    pTypeRisk,
  });
}

export function analyzeWinterReality(
  input: ThermalSeriesInput,
  windowHours = 96
): WinterRealitySummary {
  const count = Math.min(windowHours, input.times.length);
  const acc: ThermalAccumulators = {
    hourly: [],
    valid850: [],
    validFzl: [],
    wetTypes: [],
    snowHoursPrecipMm: 0,
    snowHoursSnowCm: 0,
    snowWeighted850Sum: 0,
    snowWeightTotalMm: 0,
    totalPrecipMm: 0,
    hasPrecipData: false,
    totalSnowCm: 0,
    hasSnowData: false,
    peakSnowRateInPerHr: null,
    peakSnowTime: null,
  };

  for (let i = 0; i < count; i++) {
    const validTime = input.times[i];
    if (validTime !== undefined) accumulateThermalHour(acc, validTime, input, i);
  }

  const { estimatedSlr, slrSource } = computeEstimatedSlr(
    acc.snowHoursSnowCm,
    acc.snowHoursPrecipMm,
    acc.snowWeighted850Sum,
    acc.snowWeightTotalMm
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
    totalSnowIn: acc.hasSnowData ? cmToIn(acc.totalSnowCm) : null,
    totalPrecipIn: acc.hasPrecipData ? mmToIn(acc.totalPrecipMm) : null,
    windowHours: count,
    peakSnowRateInPerHr: acc.peakSnowRateInPerHr,
    peakSnowTime: acc.peakSnowTime,
    hourly: acc.hourly,
  };
}

/**
 * Returns true when vertical thermal profile / winter signals are relevant:
 * active winter precipitation type, snow, refreeze/black-ice risk, or measurable
 * precipitation occurring in a near-freezing atmospheric column.
 * Dry cold days and warm rain (surface > 42°F) return false.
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
    if (h.temp2mF !== null && h.temp2mF > 42) return false;
    return (
      (h.temp2mF !== null && h.temp2mF <= 38) ||
      (h.temp850C !== null && h.temp850C <= 2) ||
      (h.freezingLevelFt !== null && h.freezingLevelFt <= 4500)
    );
  });
}
