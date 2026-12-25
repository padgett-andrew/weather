import type { ActiveAlert, AirQualitySummary } from "@/lib/types/weather";
import { describeWmoCode } from "./wmo-codes";

export type SkyMood =
  | "clear-day"
  | "golden-hour"
  | "clear-night"
  | "partly-cloudy"
  | "overcast"
  | "rain"
  | "snow"
  | "storm";

function parseLocalMinutesOfDay(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const match = /T(\d{2}):(\d{2})/.exec(iso);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function getCurrentLocalMinutes(now: Date, timezone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === "hour")?.value);
    const m = Number(parts.find((p) => p.type === "minute")?.value);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return (h % 24) * 60 + m;
  } catch {
    return null;
  }
}

/**
 * Resolves the atmospheric sky horizon mood from live weather conditions,
 * active hazards, and solar phase (day, golden hour near sunrise/sunset, night).
 */
export function resolveSkyMood(params: {
  readonly weatherCode: number | null | undefined;
  readonly isDay: boolean;
  readonly sunrise?: string | null;
  readonly sunset?: string | null;
  readonly timezone: string;
  readonly now: Date;
  readonly alerts?: readonly ActiveAlert[];
}): SkyMood {
  const hasSevere = (params.alerts ?? []).some(
    (a) => a.severity === "Extreme" || /tornado|severe thunderstorm|hurricane/i.test(a.event)
  );
  if (hasSevere) return "storm";

  const cat = describeWmoCode(params.weatherCode, params.isDay).category;
  if (cat === "storm") return "storm";
  if (cat === "snow" || cat === "freezing") return "snow";
  if (cat === "rain" || cat === "drizzle") return "rain";
  if (cat === "cloudy" || cat === "fog") return "overcast";

  const nowMin = getCurrentLocalMinutes(params.now, params.timezone);
  const riseMin = parseLocalMinutesOfDay(params.sunrise);
  const setMin = parseLocalMinutesOfDay(params.sunset);
  if (nowMin !== null) {
    const nearSunrise = riseMin !== null && Math.abs(nowMin - riseMin) <= 50;
    const nearSunset = setMin !== null && Math.abs(nowMin - setMin) <= 55;
    if (nearSunrise || nearSunset) return "golden-hour";
  }

  if (!params.isDay) return "clear-night";
  if (cat === "partly-cloudy") return "partly-cloudy";
  return "clear-day";
}

/**
 * Formats local clock time for the active city header (e.g., "3:42 PM CST").
 */
export function formatLocationLocalTime(now: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone,
      timeZoneName: "short",
    }).format(now);
  } catch {
    return "";
  }
}

/**
 * Formats climate departure in natural English without jargon ("8° warmer than average").
 */
export function formatClimateDepartureNote(
  departureF: number | null | undefined,
  unit: "F" | "C" = "F"
): string | null {
  if (departureF === null || departureF === undefined || !Number.isFinite(departureF)) return null;
  const scaled = unit === "C" ? Math.round((departureF * 5) / 9) : Math.round(departureF);
  const mag = Math.abs(scaled);
  if (mag < 3) return "Right around seasonal average";
  return scaled > 0 ? `${mag}° warmer than average` : `${mag}° cooler than average`;
}

/**
 * Synthesizes a concise, high-signal 1-sentence forecaster take for calm, dry days
 * so the Today hero never renders an empty 0% void.
 */
export function buildCalmDayTake(params: {
  readonly conditionLabel: string;
  readonly windMph: number | null;
  readonly gustMph: number | null;
  readonly dewpointLabel: string;
  readonly departureF: number | null;
  readonly airQuality?: AirQualitySummary | null;
  readonly unit?: "F" | "C";
}): string {
  const parts: string[] = [];
  const cond = params.conditionLabel.trim();
  const baseCond = cond && cond !== "—" ? cond : "Dry skies";

  const dep = formatClimateDepartureNote(params.departureF, params.unit ?? "F");
  if (dep && dep !== "Right around seasonal average") {
    parts.push(`${baseCond} and ${dep.toLowerCase()}`);
  } else {
    parts.push(`${baseCond} with steady dry air ahead`);
  }

  if (params.gustMph !== null && params.gustMph >= 24) {
    parts.push(`gusts near ${Math.round(params.gustMph)} mph`);
  } else if (params.windMph !== null && params.windMph >= 15) {
    parts.push(`breezy at ${Math.round(params.windMph)} mph`);
  } else if (params.dewpointLabel) {
    parts.push(`${params.dewpointLabel.toLowerCase()} air`);
  }

  if (params.airQuality && (params.airQuality.usAqi ?? 0) > 100) {
    parts.push(
      `air quality ${params.airQuality.category.toLowerCase()} (AQI ${params.airQuality.usAqi})`
    );
  }

  const sentence = parts.join(", ");
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;
}

/**
 * Computes Slippy-map XYZ tile coordinates and normalized fractional point offset
 * inside the center tile for lightweight static radar previews.
 */
export function latLonToSlippyTile(
  lat: number,
  lon: number,
  zoom: number
): { readonly x: number; readonly y: number; readonly fracX: number; readonly fracY: number } {
  const n = 2 ** zoom;
  const rawX = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const rawY = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const x = Math.max(0, Math.min(n - 1, Math.floor(rawX)));
  const y = Math.max(0, Math.min(n - 1, Math.floor(rawY)));
  return {
    x,
    y,
    fracX: rawX - x,
    fracY: rawY - y,
  };
}
