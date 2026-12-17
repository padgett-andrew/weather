export const Y_TICK_SLOTS = [0, 1, 2, 3, 4] as const;

export interface AxisBounds {
  readonly min: number;
  readonly max: number;
}

export function computeAxisBounds(
  nums: readonly number[],
  explicitMin?: number,
  explicitMax?: number
): AxisBounds {
  let min = explicitMin ?? (nums.length ? Math.min(...nums) : 0);
  let max = explicitMax ?? (nums.length ? Math.max(...nums) : 10);
  if (min === max) {
    min -= 1;
    max += 1;
  } else if (explicitMin === undefined || explicitMax === undefined) {
    const span = max - min;
    if (explicitMin === undefined) {
      min = min >= 0 ? Math.max(0, min - span * 0.08) : min - span * 0.1;
    }
    if (explicitMax === undefined) {
      max = max + span * 0.1;
    }
  }
  return { min, max };
}

export function tickValueAtSlot(bounds: AxisBounds, slot: number): number {
  return bounds.min + ((bounds.max - bounds.min) * slot) / (Y_TICK_SLOTS.length - 1);
}

/**
 * Computes a clean right-hand axis ceiling (in inches/hr) for hourly liquid
 * precipitation bars so light rain stays legible without conflating onto 0–100%.
 */
export function computePrecipRateAxisMax(
  values: readonly (number | null)[]
): number {
  let peak = 0;
  for (const v of values) {
    if (typeof v === "number" && Number.isFinite(v) && v > peak) peak = v;
  }
  if (peak <= 0.25) return 0.25;
  if (peak <= 1.0) return Math.ceil(peak * 4) / 4;
  return Math.ceil(peak * 2) / 2;
}

export function formatReadoutValue(v: number, unit: string, compact: boolean): string {
  if (compact && Math.abs(v) >= 10) return `${Math.round(v)}${unit}`;
  if (Math.abs(v) >= 10) return `${Number(v.toFixed(1))}${unit}`;
  return `${Number(v.toFixed(2))}${unit}`;
}
