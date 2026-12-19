/**
 * Pure unit conversion helpers that strictly preserve null/undefined
 * (never silently coercing missing observations to 0).
 */

function isFiniteNum(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export function cToF(c: number | null | undefined): number | null {
  if (!isFiniteNum(c)) return null;
  return round((c * 9) / 5 + 32, 1);
}

export function mmToIn(mm: number | null | undefined): number | null {
  if (!isFiniteNum(mm)) return null;
  return round(mm / 25.4, 2);
}

export function cmToIn(cm: number | null | undefined): number | null {
  if (!isFiniteNum(cm)) return null;
  return round(cm / 2.54, 1);
}

export function kmhToMph(kmh: number | null | undefined): number | null {
  if (!isFiniteNum(kmh)) return null;
  return round(kmh * 0.621371, 1);
}

export function msToMph(ms: number | null | undefined): number | null {
  if (!isFiniteNum(ms)) return null;
  return round(ms * 2.236936, 1);
}

export function ktToMph(kt: number | null | undefined): number | null {
  if (!isFiniteNum(kt)) return null;
  return round(kt * 1.150779, 1);
}

export function paToHpa(pa: number | null | undefined): number | null {
  if (!isFiniteNum(pa)) return null;
  return round(pa / 100, 1);
}

export function mToFt(m: number | null | undefined): number | null {
  if (!isFiniteNum(m)) return null;
  return Math.round(m * 3.28084);
}

export function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
