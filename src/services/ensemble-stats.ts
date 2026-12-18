import { cmToIn, mmToIn, round } from "./units";

/** Measurable precipitation threshold in mm (0.254 mm ≈ 0.01 in). */
export const MEASURABLE_PRECIP_MM = 0.25;

export interface EnsembleMemberSeries {
  /** Member identifier, e.g. "ecmwf_ifs025_member01" */
  readonly memberId: string;
  readonly model: string;
  /** Hourly liquid-equivalent precipitation in mm (null = missing) */
  readonly precipMm: readonly (number | null)[];
  /** Hourly snowfall in cm (null = missing) */
  readonly snowfallCm: readonly (number | null)[];
}

export interface PercentileBand {
  readonly p10: number | null;
  readonly p50: number | null;
  readonly p90: number | null;
  readonly min: number | null;
  readonly max: number | null;
  readonly validMembers: number;
}

export interface HourlyEnsemblePoint {
  readonly validTime: string;
  readonly precipIn: PercentileBand;
  readonly cumulativePrecipIn: PercentileBand;
  readonly cumulativeSnowIn: PercentileBand;
  /** Fraction (0..100) of valid members with measurable precip this hour */
  readonly agreementPct: number | null;
}

export interface WindowAgreementSummary {
  readonly hours: number;
  readonly totalMembers: number;
  readonly validMembers: number;
  readonly wetMembers: number;
  /** Percentage (0..100) of valid members with >= 0.01 in total precip in window */
  readonly agreementPct: number | null;
  /** Unconditional cumulative QPF percentiles (inches) across all valid members */
  readonly qpfIn: PercentileBand;
  /** Conditional QPF percentiles (inches) computed ONLY across wet members */
  readonly conditionalQpfIn: PercentileBand;
  /** Unconditional cumulative snowfall percentiles (inches) */
  readonly snowIn: PercentileBand;
  /** Conditional snowfall percentiles (inches) among members with >= 0.1 in snow */
  readonly conditionalSnowIn: PercentileBand;
}

/**
 * Computes a percentile (0..100) using linear interpolation on a pre-sorted array.
 * Returns null when no valid values exist (never coerces empty to 0).
 */
export function computePercentile(
  sortedValues: readonly number[],
  percentile: number
): number | null {
  if (sortedValues.length === 0) return null;
  if (sortedValues.length === 1) return sortedValues[0];
  const clamped = Math.max(0, Math.min(100, percentile));
  const rank = (clamped / 100) * (sortedValues.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  if (lower === upper) return sortedValues[lower];
  const weight = rank - lower;
  return sortedValues[lower] + weight * (sortedValues[upper] - sortedValues[lower]);
}

export function buildPercentileBand(
  values: readonly (number | null)[],
  decimals = 2
): PercentileBand {
  const valid = values
    .filter((v): v is number => v !== null && !Number.isNaN(v))
    .sort((a, b) => a - b);

  if (valid.length === 0) {
    return {
      p10: null,
      p50: null,
      p90: null,
      min: null,
      max: null,
      validMembers: 0,
    };
  }

  const r = (v: number | null) => (v === null ? null : round(v, decimals));
  return {
    p10: r(computePercentile(valid, 10)),
    p50: r(computePercentile(valid, 50)),
    p90: r(computePercentile(valid, 90)),
    min: r(valid[0]),
    max: r(valid[valid.length - 1]),
    validMembers: valid.length,
  };
}

/**
 * Slices each ensemble member's hourly arrays to a forward rolling window
 * starting at `startIndex` (typically the current local hour) up to `maxHours`.
 */
export function sliceEnsembleMembers(
  members: readonly EnsembleMemberSeries[],
  startIndex: number,
  maxHours: number
): EnsembleMemberSeries[] {
  const safeStart = Math.max(0, startIndex);
  const end = safeStart + Math.max(0, maxHours);
  return members.map((member) => ({
    ...member,
    precipMm: member.precipMm.slice(safeStart, end),
    snowfallCm: member.snowfallCm.slice(safeStart, end),
  }));
}

/**
 * Computes hourly ensemble percentiles and cumulative QPF/snowfall trajectories
 * across all supplied ensemble members.
 */
export function computeHourlyEnsemble(
  times: readonly string[],
  members: readonly EnsembleMemberSeries[]
): HourlyEnsemblePoint[] {
  const runningPrecipMm: (number | null)[] = members.map(() => 0);
  const runningSnowCm: (number | null)[] = members.map(() => 0);
  const hasAnyPrecip: boolean[] = members.map(() => false);
  const hasAnySnow: boolean[] = members.map(() => false);

  return times.map((validTime, idx) => {
    const stepPrecipIn: (number | null)[] = [];
    const cumPrecipIn: (number | null)[] = [];
    const cumSnowIn: (number | null)[] = [];
    let validCount = 0;
    let wetCount = 0;

    for (let m = 0; m < members.length; m++) {
      const pMm = members[m].precipMm[idx] ?? null;
      const sCm = members[m].snowfallCm[idx] ?? null;

      if (pMm !== null && !Number.isNaN(pMm)) {
        hasAnyPrecip[m] = true;
        runningPrecipMm[m] = (runningPrecipMm[m] ?? 0) + pMm;
        stepPrecipIn.push(mmToIn(pMm));
        validCount += 1;
        if (pMm >= MEASURABLE_PRECIP_MM) wetCount += 1;
      } else {
        stepPrecipIn.push(null);
      }

      cumPrecipIn.push(hasAnyPrecip[m] ? mmToIn(runningPrecipMm[m]) : null);

      if (sCm !== null && !Number.isNaN(sCm)) {
        hasAnySnow[m] = true;
        runningSnowCm[m] = (runningSnowCm[m] ?? 0) + sCm;
      }
      cumSnowIn.push(hasAnySnow[m] ? cmToIn(runningSnowCm[m]) : null);
    }

    return {
      validTime,
      precipIn: buildPercentileBand(stepPrecipIn, 2),
      cumulativePrecipIn: buildPercentileBand(cumPrecipIn, 2),
      cumulativeSnowIn: buildPercentileBand(cumSnowIn, 1),
      agreementPct:
        validCount > 0 ? Math.round((wetCount / validCount) * 100) : null,
    };
  });
}

/**
 * Summarizes member agreement vs. conditional intensity over the first `hours`
 * of the forecast window (e.g., 24h, 48h, or 72h).
 */
export function summarizeEnsembleWindow(
  members: readonly EnsembleMemberSeries[],
  hours: number
): WindowAgreementSummary {
  const memberTotalsPrecipIn: (number | null)[] = [];
  const wetTotalsPrecipIn: number[] = [];
  const memberTotalsSnowIn: (number | null)[] = [];
  const snowyTotalsSnowIn: number[] = [];

  let validMembers = 0;
  let wetMembers = 0;

  for (const member of members) {
    let precipMmSum = 0;
    let precipValid = false;
    let snowCmSum = 0;
    let snowValid = false;

    const limit = Math.min(hours, member.precipMm.length);
    for (let i = 0; i < limit; i++) {
      const p = member.precipMm[i];
      if (p !== null && p !== undefined && !Number.isNaN(p)) {
        precipMmSum += p;
        precipValid = true;
      }
      const s = member.snowfallCm[i];
      if (s !== null && s !== undefined && !Number.isNaN(s)) {
        snowCmSum += s;
        snowValid = true;
      }
    }

    if (precipValid) {
      validMembers += 1;
      const totalIn = mmToIn(precipMmSum);
      memberTotalsPrecipIn.push(totalIn);
      if (precipMmSum >= MEASURABLE_PRECIP_MM && totalIn !== null) {
        wetMembers += 1;
        wetTotalsPrecipIn.push(totalIn);
      }
    } else {
      memberTotalsPrecipIn.push(null);
    }

    if (snowValid) {
      const totalSnow = cmToIn(snowCmSum);
      memberTotalsSnowIn.push(totalSnow);
      if (totalSnow !== null && totalSnow >= 0.1) {
        snowyTotalsSnowIn.push(totalSnow);
      }
    } else {
      memberTotalsSnowIn.push(null);
    }
  }

  return {
    hours,
    totalMembers: members.length,
    validMembers,
    wetMembers,
    agreementPct:
      validMembers > 0 ? Math.round((wetMembers / validMembers) * 100) : null,
    qpfIn: buildPercentileBand(memberTotalsPrecipIn, 2),
    conditionalQpfIn: buildPercentileBand(wetTotalsPrecipIn, 2),
    snowIn: buildPercentileBand(memberTotalsSnowIn, 1),
    conditionalSnowIn: buildPercentileBand(snowyTotalsSnowIn, 1),
  };
}
