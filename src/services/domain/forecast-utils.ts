/**
 * Pure forecast domain calculations: 10-day thermal range bar geometry,
 * temperature-mapped color stops, compass directions, and date/hour helpers.
 * Strictly preserves null values without coercing missing data to 0.
 */

export interface DailyRangeInput {
  readonly tempMinF: number | null;
  readonly tempMaxF: number | null;
}

export interface ThermalBounds {
  readonly globalMinF: number | null;
  readonly globalMaxF: number | null;
}

export interface ThermalBarGeometry {
  readonly leftPct: number;
  readonly widthPct: number;
  readonly lowColor: string;
  readonly midColor: string;
  readonly highColor: string;
  readonly gradientCss: string;
}

export function computeThermalBounds(days: readonly DailyRangeInput[]): ThermalBounds {
  let minVal = Infinity;
  let maxVal = -Infinity;

  for (const d of days) {
    if (d.tempMinF !== null && !Number.isNaN(d.tempMinF)) {
      if (d.tempMinF < minVal) minVal = d.tempMinF;
    }
    if (d.tempMaxF !== null && !Number.isNaN(d.tempMaxF)) {
      if (d.tempMaxF > maxVal) maxVal = d.tempMaxF;
    }
  }

  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    return { globalMinF: null, globalMaxF: null };
  }

  return { globalMinF: minVal, globalMaxF: maxVal };
}

/**
 * Maps a temperature in °F to a theme-aware Sanctuary semantic mineral token.
 */
function tempFToColor(tempF: number): string {
  if (tempF <= 5) return "var(--pd-color-violet)"; // Arctic
  if (tempF <= 20) return "var(--pd-color-blue)"; // Deep cold
  if (tempF <= 32) return "var(--pd-color-cerulean-bright)"; // Freezing
  if (tempF <= 45) return "var(--pd-color-teal)"; // Crisp cool
  if (tempF <= 58) return "var(--pd-color-sage)"; // Mild
  if (tempF <= 72) return "var(--pd-color-amber)"; // Warm
  if (tempF <= 85) return "var(--pd-color-terracotta)"; // Hot
  return "var(--pd-color-rose)"; // Extreme heat
}

/**
 * Computes the normalized horizontal bar position & temperature gradient
 * for a single day within the 10-day global temperature envelope.
 */
export function computeThermalBarGeometry(
  dayMinF: number | null,
  dayMaxF: number | null,
  bounds: ThermalBounds
): ThermalBarGeometry | null {
  if (
    dayMinF === null ||
    dayMaxF === null ||
    bounds.globalMinF === null ||
    bounds.globalMaxF === null
  ) {
    return null;
  }

  const span = Math.max(bounds.globalMaxF - bounds.globalMinF, 1);
  const clampedLow = Math.max(bounds.globalMinF, Math.min(dayMinF, dayMaxF));
  const clampedHigh = Math.min(bounds.globalMaxF, Math.max(dayMinF, dayMaxF));

  const leftPct = ((clampedLow - bounds.globalMinF) / span) * 100;
  const rawWidth = ((clampedHigh - clampedLow) / span) * 100;
  // Ensure even nearly-flat diurnal days show a crisp visible pill
  const widthPct = Math.max(rawWidth, 6);
  const adjustedLeft = Math.min(leftPct, 100 - widthPct);

  const lowColor = tempFToColor(clampedLow);
  const midColor = tempFToColor((clampedLow + clampedHigh) / 2);
  const highColor = tempFToColor(clampedHigh);

  return {
    leftPct: Math.round(adjustedLeft * 10) / 10,
    widthPct: Math.round(widthPct * 10) / 10,
    lowColor,
    midColor,
    highColor,
    gradientCss: `linear-gradient(90deg, ${lowColor} 0%, ${midColor} 50%, ${highColor} 100%)`,
  };
}

/**
 * Computes normalized dot position (0-100%) for a current temperature
 * overlaid onto Today's thermal bar track.
 */
export function computeCurrentTempDotPct(
  currentTempF: number | null,
  bounds: ThermalBounds
): number | null {
  if (currentTempF === null || bounds.globalMinF === null || bounds.globalMaxF === null) {
    return null;
  }
  const span = Math.max(bounds.globalMaxF - bounds.globalMinF, 1);
  const pct = ((currentTempF - bounds.globalMinF) / span) * 100;
  return Math.round(Math.max(0, Math.min(100, pct)) * 10) / 10;
}

export function degToCompass16(deg: number | null | undefined): string {
  if (deg === null || deg === undefined || !Number.isFinite(deg)) return "—";
  const dirs = [
    "N",
    "NNE",
    "NE",
    "ENE",
    "E",
    "ESE",
    "SE",
    "SSE",
    "S",
    "SSW",
    "SW",
    "WSW",
    "W",
    "WNW",
    "NW",
    "NNW",
  ] as const;
  const norm = ((deg % 360) + 360) % 360;
  return dirs[Math.round(norm / 22.5) % 16] ?? "—";
}

export function formatWindDisplay(
  windMph: number | null | undefined,
  windDirDeg: number | null | undefined
): string {
  if (windMph === null || windMph === undefined || !Number.isFinite(windMph)) return "—";
  const speed = Math.round(windMph);
  if (speed === 0) return "Calm";
  const dir = degToCompass16(windDirDeg);
  return dir !== "—" ? `${dir} ${speed} mph` : `${speed} mph`;
}

export function formatWindGustSub(
  windMph: number | null | undefined,
  gustMph: number | null | undefined
): string | null {
  if (gustMph === null || gustMph === undefined || !Number.isFinite(gustMph)) return null;
  if (
    windMph !== null &&
    windMph !== undefined &&
    Number.isFinite(windMph) &&
    gustMph <= windMph + 3
  ) {
    return null;
  }
  return `Gusts ${Math.round(gustMph)} mph`;
}

export function formatStationWind(
  windMph: number | null | undefined,
  windGustMph: number | null | undefined,
  windDirDeg: number | null | undefined
): string {
  const base = formatWindDisplay(windMph, windDirDeg);
  if (base === "—" || base === "Calm") return base;
  if (
    windGustMph !== null &&
    windGustMph !== undefined &&
    Number.isFinite(windGustMph) &&
    windMph !== null &&
    windMph !== undefined &&
    windGustMph > windMph + 3
  ) {
    return `${base} · G${Math.round(windGustMph)}`;
  }
  return base;
}

export function formatDayLabel(
  isoDate: string,
  index: number,
  todayIsoDate?: string
): { weekday: string; monthDay: string; fullDate: string; isToday: boolean } {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    return { weekday: isoDate, monthDay: "", fullDate: isoDate, isToday: index === 0 };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Use UTC noon to avoid local timezone midnight drift when formatting calendar dates
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));

  const shortWeekday = dt.toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: "UTC",
  });
  const longWeekday = dt.toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });
  const monthShort = dt.toLocaleDateString("en-US", {
    month: "short",
    timeZone: "UTC",
  });

  const isToday = todayIsoDate ? isoDate === todayIsoDate : index === 0;
  return {
    weekday: isToday ? "Today" : shortWeekday,
    monthDay: `${monthShort} ${day}`,
    fullDate: isToday ? `Today, ${monthShort} ${day}` : `${longWeekday}, ${monthShort} ${day}`,
    isToday,
  };
}

export function formatLocalTimeHm(isoLocal: string | null | undefined): string {
  if (!isoLocal) return "—";
  const match = isoLocal.match(/T(\d{2}):(\d{2})/);
  if (!match) return isoLocal;
  const hour = Number(match[1]);
  const min = match[2];
  const ampm = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${min} ${ampm}`;
}

export function formatHourTick(isoLocal: string, includeDate: boolean): string {
  const match = isoLocal.match(/(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return isoLocal;
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const ampm = hour >= 12 ? "p" : "a";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  if (!includeDate) return `${h12}${ampm}`;
  return `${month}/${day} ${h12}${ampm}`;
}
