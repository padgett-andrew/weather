import type {
  EnsembleMemberSeries,
  HourlyEnsemblePoint,
  PercentileBand,
  SnowExceedanceOdds,
  WindowAgreementSummary,
} from "@/lib/types/weather";
import { cmToIn, mmToIn, round } from "./units";

/** Measurable precipitation threshold in mm (0.254 mm ≈ 0.01 in). */
const MEASURABLE_PRECIP_MM = 0.25;

/**
 * Computes a percentile (0..100) using linear interpolation on a pre-sorted array.
 * Returns null when no valid values exist (never coerces empty to 0).
 */
export function computePercentile(
  sortedValues: readonly number[],
  percentile: number
): number | null {
  if (sortedValues.length === 0) return null;
  if (sortedValues.length === 1) return sortedValues[0] ?? null;
  const clamped = Math.max(0, Math.min(100, percentile));
  const rank = (clamped / 100) * (sortedValues.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  const loVal = sortedValues[lower];
  const hiVal = sortedValues[upper];
  if (loVal === undefined || hiVal === undefined) return null;
  if (lower === upper) return loVal;
  const weight = rank - lower;
  return loVal + weight * (hiVal - loVal);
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

  const r = (v: number | null | undefined) =>
    v === null || v === undefined ? null : round(v, decimals);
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

interface RunningEnsembleState {
  readonly precipMm: number[];
  readonly snowCm: number[];
  readonly hasPrecip: boolean[];
  readonly hasSnow: boolean[];
  readonly lastValidPrecipIdx: number[];
  readonly lastValidSnowIdx: number[];
}

function findLastValidIndex(arr: readonly (number | null)[]): number {
  for (let i = arr.length - 1; i >= 0; i--) {
    const v = arr[i];
    if (typeof v === "number" && Number.isFinite(v)) return i;
  }
  return -1;
}

function stepMemberHour(
  member: EnsembleMemberSeries,
  memberIdx: number,
  hourIdx: number,
  state: RunningEnsembleState
): {
  stepPrecipIn: number | null;
  cumPrecipIn: number | null;
  cumSnowIn: number | null;
  valid: boolean;
  wet: boolean;
} {
  const pMm = member.precipMm[hourIdx] ?? null;
  const sCm = member.snowfallCm[hourIdx] ?? null;
  let stepPrecipIn: number | null = null;
  let valid = false;
  let wet = false;

  if (pMm !== null && Number.isFinite(pMm)) {
    state.hasPrecip[memberIdx] = true;
    state.precipMm[memberIdx] = (state.precipMm[memberIdx] ?? 0) + pMm;
    stepPrecipIn = mmToIn(pMm);
    valid = true;
    wet = pMm >= MEASURABLE_PRECIP_MM;
  }

  if (sCm !== null && Number.isFinite(sCm)) {
    state.hasSnow[memberIdx] = true;
    state.snowCm[memberIdx] = (state.snowCm[memberIdx] ?? 0) + sCm;
  }

  const withinPrecipHorizon = hourIdx <= (state.lastValidPrecipIdx[memberIdx] ?? -1);
  const withinSnowHorizon = hourIdx <= (state.lastValidSnowIdx[memberIdx] ?? -1);

  return {
    stepPrecipIn,
    cumPrecipIn:
      withinPrecipHorizon && state.hasPrecip[memberIdx]
        ? mmToIn(state.precipMm[memberIdx] ?? 0)
        : null,
    cumSnowIn:
      withinSnowHorizon && state.hasSnow[memberIdx] ? cmToIn(state.snowCm[memberIdx] ?? 0) : null,
    valid,
    wet,
  };
}

function aggregateHourStep(
  validTime: string,
  idx: number,
  members: readonly EnsembleMemberSeries[],
  state: RunningEnsembleState
): HourlyEnsemblePoint {
  const stepPrecipIn: (number | null)[] = [];
  const cumPrecipIn: (number | null)[] = [];
  const cumSnowIn: (number | null)[] = [];
  let validCount = 0;
  let wetCount = 0;

  for (let m = 0; m < members.length; m++) {
    const member = members[m];
    if (!member) continue;
    const step = stepMemberHour(member, m, idx, state);
    stepPrecipIn.push(step.stepPrecipIn);
    cumPrecipIn.push(step.cumPrecipIn);
    cumSnowIn.push(step.cumSnowIn);
    if (step.valid) validCount += 1;
    if (step.wet) wetCount += 1;
  }

  return {
    validTime,
    precipIn: buildPercentileBand(stepPrecipIn, 2),
    cumulativePrecipIn: buildPercentileBand(cumPrecipIn, 2),
    cumulativeSnowIn: buildPercentileBand(cumSnowIn, 1),
    agreementPct: validCount > 0 ? Math.round((wetCount / validCount) * 100) : null,
  };
}

/**
 * Computes hourly ensemble percentiles and cumulative QPF/snowfall trajectories
 * across all supplied ensemble members.
 */
export function computeHourlyEnsemble(
  times: readonly string[],
  members: readonly EnsembleMemberSeries[]
): HourlyEnsemblePoint[] {
  const state: RunningEnsembleState = {
    precipMm: members.map(() => 0),
    snowCm: members.map(() => 0),
    hasPrecip: members.map(() => false),
    hasSnow: members.map(() => false),
    lastValidPrecipIdx: members.map((m) => findLastValidIndex(m.precipMm)),
    lastValidSnowIdx: members.map((m) => findLastValidIndex(m.snowfallCm)),
  };

  return times.map((validTime, idx) => aggregateHourStep(validTime, idx, members, state));
}

function sumMemberWindow(
  member: EnsembleMemberSeries,
  hours: number
): {
  precipMmSum: number;
  precipValid: boolean;
  snowCmSum: number;
  snowValid: boolean;
} {
  let precipMmSum = 0;
  let precipValid = false;
  let snowCmSum = 0;
  let snowValid = false;

  const limit = Math.min(hours, Math.max(member.precipMm.length, member.snowfallCm.length));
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

  return { precipMmSum, precipValid, snowCmSum, snowValid };
}

/**
 * Computes the percentage (0..100) of valid ensemble members reaching standard
 * snowfall accumulation thresholds. Returns null when no valid snow members exist.
 */
export function computeSnowExceedance(
  totalsIn: readonly (number | null)[]
): SnowExceedanceOdds | null {
  const valid = totalsIn.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) return null;

  const pctAt = (threshold: number): number => {
    let hits = 0;
    for (const v of valid) {
      if (v >= threshold) hits += 1;
    }
    return Math.round((hits / valid.length) * 100);
  };

  return {
    ge1Pct: pctAt(1),
    ge2Pct: pctAt(2),
    ge4Pct: pctAt(4),
    ge6Pct: pctAt(6),
    ge8Pct: pctAt(8),
    ge12Pct: pctAt(12),
  };
}

/**
 * Summarizes member agreement vs. conditional intensity over the first `hours`
 * of the forecast window (e.g., 24h, 48h, 72h, or 96h).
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
    const totals = sumMemberWindow(member, hours);

    if (totals.precipValid) {
      validMembers += 1;
      const totalIn = mmToIn(totals.precipMmSum);
      memberTotalsPrecipIn.push(totalIn);
      if (totals.precipMmSum >= MEASURABLE_PRECIP_MM && totalIn !== null) {
        wetMembers += 1;
        wetTotalsPrecipIn.push(totalIn);
      }
    } else {
      memberTotalsPrecipIn.push(null);
    }

    if (totals.snowValid) {
      const totalSnow = cmToIn(totals.snowCmSum);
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
    agreementPct: validMembers > 0 ? Math.round((wetMembers / validMembers) * 100) : null,
    qpfIn: buildPercentileBand(memberTotalsPrecipIn, 2),
    conditionalQpfIn: buildPercentileBand(wetTotalsPrecipIn, 2),
    snowIn: buildPercentileBand(memberTotalsSnowIn, 1),
    conditionalSnowIn: buildPercentileBand(snowyTotalsSnowIn, 1),
    snowExceedance: computeSnowExceedance(memberTotalsSnowIn),
  };
}
