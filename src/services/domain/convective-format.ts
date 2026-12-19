import type { NexradFrame } from "@/lib/types/weather";

/**
 * Pure convective/radar domain helpers: NEXRAD tile loop specs, LSR distance
 * and label formatting, and SPC Day 1 outlook categorization/polygon checks.
 */

export const NEXRAD_LOOP_FRAMES: readonly NexradFrame[] = [
  {
    id: "m50m",
    label: "-50m",
    minutesAgo: 50,
    tileUrlTemplate:
      "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m50m/{z}/{x}/{y}.png",
  },
  {
    id: "m45m",
    label: "-45m",
    minutesAgo: 45,
    tileUrlTemplate:
      "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m45m/{z}/{x}/{y}.png",
  },
  {
    id: "m40m",
    label: "-40m",
    minutesAgo: 40,
    tileUrlTemplate:
      "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m40m/{z}/{x}/{y}.png",
  },
  {
    id: "m35m",
    label: "-35m",
    minutesAgo: 35,
    tileUrlTemplate:
      "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m35m/{z}/{x}/{y}.png",
  },
  {
    id: "m30m",
    label: "-30m",
    minutesAgo: 30,
    tileUrlTemplate:
      "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m30m/{z}/{x}/{y}.png",
  },
  {
    id: "m25m",
    label: "-25m",
    minutesAgo: 25,
    tileUrlTemplate:
      "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m25m/{z}/{x}/{y}.png",
  },
  {
    id: "m20m",
    label: "-20m",
    minutesAgo: 20,
    tileUrlTemplate:
      "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m20m/{z}/{x}/{y}.png",
  },
  {
    id: "m15m",
    label: "-15m",
    minutesAgo: 15,
    tileUrlTemplate:
      "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m15m/{z}/{x}/{y}.png",
  },
  {
    id: "m10m",
    label: "-10m",
    minutesAgo: 10,
    tileUrlTemplate:
      "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m10m/{z}/{x}/{y}.png",
  },
  {
    id: "m05m",
    label: "-5m",
    minutesAgo: 5,
    tileUrlTemplate:
      "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m05m/{z}/{x}/{y}.png",
  },
  {
    id: "live",
    label: "Live",
    minutesAgo: 0,
    tileUrlTemplate:
      "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913/{z}/{x}/{y}.png",
  },
];

export const LSR_RADIUS_MILES = 100;

const EARTH_RADIUS_MILES = 3958.7613;

export function haversineMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(a)));
}

const LSR_TYPE_LABELS: Record<string, string> = {
  "NON-TSTM WND GST": "Wind Gust",
  "NON-TSTM WND DMG": "Wind Damage",
  "TSTM WND GST": "Storm Wind Gust",
  "TSTM WND DMG": "Storm Wind Damage",
  "HEAVY RAIN": "Heavy Rain",
  "FLASH FLOOD": "Flash Flood",
  "FREEZING RAIN": "Freezing Rain",
  "LAKE EFFECT SNOW": "Lake-Effect Snow",
};

export function formatLsrType(raw: string): string {
  const key = raw.trim().toUpperCase();
  const mapped = LSR_TYPE_LABELS[key];
  if (mapped) return mapped;
  return raw
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatLsrMagnitude(raw: string): string {
  return raw
    .replace(/\bMPH\b/i, "mph")
    .replace(/\bInch(?:es)?\b/i, "in")
    .trim();
}

export function formatLsrLocation(raw: string): string {
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 3 && parts[0]!.toLowerCase() === parts[1]!.toLowerCase()) {
    return `${parts[0]}, ${parts[2]}`;
  }
  return parts.join(", ");
}

const SPC_CATEGORY_LABELS: Record<string, string> = {
  TSTM: "Thunderstorm Risk",
  MRGL: "Marginal Risk",
  SLGT: "Slight Risk",
  ENH: "Enhanced Risk",
  MDT: "Moderate Risk",
  HIGH: "High Risk",
  "GENERAL THUNDERSTORMS": "Thunderstorm Risk",
  "GENERAL THUNDERSTORMS RISK": "Thunderstorm Risk",
  "MARGINAL RISK": "Marginal Risk",
  "SLIGHT RISK": "Slight Risk",
  "ENHANCED RISK": "Enhanced Risk",
  "MODERATE RISK": "Moderate Risk",
  "HIGH RISK": "High Risk",
};

const SPC_NONE_LABELS = new Set([
  "NONE",
  "NO THUNDERSTORM",
  "NO THUNDERSTORMS",
  "NO TSTM",
  "NO SEVERE",
]);

export function formatSpcCategory(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (SPC_NONE_LABELS.has(upper)) return null;
  const mapped = SPC_CATEGORY_LABELS[upper];
  if (mapped) return mapped;
  return trimmed.toLowerCase().replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function hasCoordinatePair(coords: unknown): boolean {
  if (!Array.isArray(coords) || coords.length === 0) return false;
  if (
    coords.length >= 2 &&
    typeof coords[0] === "number" &&
    Number.isFinite(coords[0]) &&
    typeof coords[1] === "number" &&
    Number.isFinite(coords[1])
  ) {
    return true;
  }
  return coords.some(hasCoordinatePair);
}

function hasDrawableGeometry(geometry: unknown): boolean {
  if (!geometry || typeof geometry !== "object") return false;
  const g = geometry as {
    type?: unknown;
    coordinates?: unknown;
    geometries?: unknown;
  };
  if (g.type === "GeometryCollection") {
    return Array.isArray(g.geometries) && g.geometries.some(hasDrawableGeometry);
  }
  return hasCoordinatePair(g.coordinates);
}

export function hasSpcOutlookPolygons(geoJson: unknown): boolean {
  if (!geoJson || typeof geoJson !== "object") return false;
  const features = (geoJson as { features?: unknown }).features;
  if (!Array.isArray(features)) return false;
  return features.some((feature) => {
    if (!feature || typeof feature !== "object") return false;
    const f = feature as { geometry?: unknown; properties?: unknown };
    if (!hasDrawableGeometry(f.geometry)) return false;
    const props = f.properties;
    if (!props || typeof props !== "object") return false;
    const p = props as Record<string, unknown>;
    const label = typeof p.LABEL === "string" ? p.LABEL : null;
    const label2 = typeof p.LABEL2 === "string" ? p.LABEL2 : null;
    return (formatSpcCategory(label) ?? formatSpcCategory(label2)) !== null;
  });
}

/**
 * Selects which NEXRAD frame indices should be mounted on Leaflet:
 * only the active frame while paused, plus the next 2 adjacent frames once
 * playback or timeline scrubbing is engaged.
 */
export function computeFramesToMount(
  activeIdx: number,
  total: number,
  preloadAdjacent: boolean
): number[] {
  if (total <= 0) return [];
  const safe = Math.max(0, Math.min(total - 1, activeIdx));
  if (!preloadAdjacent || total === 1) return [safe];
  const indices = new Set<number>([safe, (safe + 1) % total]);
  if (total > 2) indices.add((safe + 2) % total);
  return [...indices];
}
