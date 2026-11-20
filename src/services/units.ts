/**
 * Pure unit conversion helpers that strictly preserve null/undefined
 * (never silently coercing missing observations to 0).
 */

export function cToF(c: number | null | undefined): number | null {
  if (c === null || c === undefined || Number.isNaN(c)) return null;
  return round((c * 9) / 5 + 32, 1);
}

export function mmToIn(mm: number | null | undefined): number | null {
  if (mm === null || mm === undefined || Number.isNaN(mm)) return null;
  return round(mm / 25.4, 2);
}

export function cmToIn(cm: number | null | undefined): number | null {
  if (cm === null || cm === undefined || Number.isNaN(cm)) return null;
  return round(cm / 2.54, 1);
}

export function kmhToMph(kmh: number | null | undefined): number | null {
  if (kmh === null || kmh === undefined || Number.isNaN(kmh)) return null;
  return round(kmh * 0.621371, 1);
}

export function msToMph(ms: number | null | undefined): number | null {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return null;
  return round(ms * 2.236936, 1);
}

export function paToHpa(pa: number | null | undefined): number | null {
  if (pa === null || pa === undefined || Number.isNaN(pa)) return null;
  return round(pa / 100, 1);
}

export function mToFt(m: number | null | undefined): number | null {
  if (m === null || m === undefined || Number.isNaN(m)) return null;
  return Math.round(m * 3.28084);
}

export function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
