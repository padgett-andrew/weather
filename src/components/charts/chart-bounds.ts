export const Y_TICK_SLOTS = [0, 1, 2, 3, 4] as const;

export interface AxisBounds {
  readonly min: number;
  readonly max: number;
}

function normalizeOrder(
  min: number,
  max: number,
  hasExplicitMin: boolean,
  hasExplicitMax: boolean
): AxisBounds {
  if (min <= max) return { min, max };
  if (hasExplicitMin && !hasExplicitMax) return { min, max: min };
  if (hasExplicitMax && !hasExplicitMin) return { min: max, max };
  return { min: max, max: min };
}

function expandFlatRange(
  val: number,
  hasExplicitMin: boolean,
  hasExplicitMax: boolean
): AxisBounds {
  if (hasExplicitMin) return { min: val, max: val + 1 };
  if (hasExplicitMax) return { min: val - 1, max: val };
  return { min: val - 1, max: val + 1 };
}

export function computeAxisBounds(
  nums: readonly number[],
  explicitMin?: number,
  explicitMax?: number
): AxisBounds {
  const hasMin = explicitMin !== undefined;
  const hasMax = explicitMax !== undefined;
  const rawMin = explicitMin ?? (nums.length ? Math.min(...nums) : 0);
  const rawMax = explicitMax ?? (nums.length ? Math.max(...nums) : 10);
  const { min, max } = normalizeOrder(rawMin, rawMax, hasMin, hasMax);

  if (min === max) return expandFlatRange(min, hasMin, hasMax);

  const span = max - min;
  const paddedMin = hasMin ? min : min >= 0 ? Math.max(0, min - span * 0.08) : min - span * 0.1;
  const paddedMax = hasMax ? max : max + span * 0.1;
  return { min: paddedMin, max: paddedMax };
}

export function tickValueAtSlot(bounds: AxisBounds, slot: number): number {
  return bounds.min + ((bounds.max - bounds.min) * slot) / (Y_TICK_SLOTS.length - 1);
}

/**
 * Computes a clean right-hand axis ceiling (in inches/hr) for hourly liquid
 * precipitation bars so light rain stays legible without conflating onto 0–100%.
 */
export function computePrecipRateAxisMax(values: readonly (number | null)[]): number {
  let peak = 0;
  for (const v of values) {
    if (typeof v === "number" && Number.isFinite(v) && v > peak) peak = v;
  }
  if (peak <= 0.25) return 0.25;
  if (peak <= 1.0) return Math.ceil(peak * 4) / 4;
  return Math.ceil(peak * 2) / 2;
}

/**
 * Computes a clean right-hand axis ceiling (in inches/hr) for hourly snowfall
 * rate bars so 0.2–2.5"/hr storm rates stay legible alongside precipitation chance.
 */
export function computeSnowRateAxisMax(values: readonly (number | null)[]): number {
  let peak = 0;
  for (const v of values) {
    if (typeof v === "number" && Number.isFinite(v) && v > peak) peak = v;
  }
  if (peak <= 0.5) return 0.5;
  if (peak <= 1.0) return 1.0;
  if (peak <= 3.0) return Math.ceil(peak * 2) / 2;
  return Math.ceil(peak);
}

export function formatReadoutValue(v: number, unit: string, compact: boolean): string {
  const trimmed = unit.trim();
  if (trimmed === "°" || trimmed === "°F" || trimmed === "%" || trimmed === "mph") {
    return `${Math.round(v)}${unit}`;
  }
  if (compact && Math.abs(v) >= 10) return `${Math.round(v)}${unit}`;
  if (Math.abs(v) >= 10) return `${Number(v.toFixed(1))}${unit}`;
  return `${Number(v.toFixed(2))}${unit}`;
}
