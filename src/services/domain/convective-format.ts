import type { NexradFrame, RadarTileSource } from "@/lib/types/weather";

/**
 * Pure convective/radar domain helpers: official NOAA MRMS radar tile loop specs
 * with multi-source fallbacks, LSR distance/label formatting, and SPC formatting.
 */

type OpenGeoRadarRegion = "conus" | "alaska" | "hawaii" | "carib" | "guam";

const RADAR_FRAME_OFFSETS = [50, 45, 40, 35, 30, 25, 20, 15, 10, 5, 0] as const;
const NOAA_MAPSERVICES_RADAR_WMS =
  "https://mapservices.weather.noaa.gov/eventdriven/services/radar/radar_base_reflectivity_time/ImageServer/WMSServer";
const NOAA_MAPSERVICES_RADAR_LAYER = "radar_base_reflectivity_time";

function resolveOpenGeoRadarRegion(lat?: number, lon?: number): OpenGeoRadarRegion | null {
  if (lat === undefined || lon === undefined) return "conus";
  if (lat >= 23 && lat <= 51 && lon >= -127 && lon <= -65) return "conus";
  if (lat > 50 && lon >= -180 && lon <= -125) return "alaska";
  if (lat >= 17 && lat <= 24 && lon >= -162 && lon <= -153) return "hawaii";
  if (lat >= 15 && lat <= 23 && lon >= -72 && lon <= -62) return "carib";
  if (lat >= 11 && lat <= 18 && lon >= 141 && lon <= 148) return "guam";
  return null;
}

function buildIemFallbackSource(minutesAgo: number): RadarTileSource {
  const suffix = minutesAgo > 0 ? `-m${String(minutesAgo).padStart(2, "0")}m` : "";
  return {
    url: `https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913${suffix}/{z}/{x}/{y}.png`,
    kind: "xyz",
  };
}

export function buildRadarLoopFrames(lat?: number, lon?: number): NexradFrame[] {
  const region = resolveOpenGeoRadarRegion(lat, lon);
  const openGeoSource: RadarTileSource | null = region
    ? {
        url: `https://opengeo.ncep.noaa.gov/geoserver/${region}/${region}_bref_qcd/ows`,
        kind: "wms",
        layers: `${region}_bref_qcd`,
        timeMode: "point",
      }
    : null;
  const mapServicesSource: RadarTileSource = {
    url: NOAA_MAPSERVICES_RADAR_WMS,
    kind: "wms",
    layers: NOAA_MAPSERVICES_RADAR_LAYER,
    timeMode: "window",
  };

  // CONUS & Alaska use NCEP OpenGeo primary (2-min cadence + cacheable + nearestValue)
  // with NOAA MapServices automatic fallback; HI/PR/Guam prefer unified MapServices primary.
  const preferOpenGeo = openGeoSource !== null && (region === "conus" || region === "alaska");

  return RADAR_FRAME_OFFSETS.map((minutesAgo) => {
    const id = minutesAgo === 0 ? "live" : `m${String(minutesAgo).padStart(2, "0")}m`;
    const label = minutesAgo === 0 ? "Live" : `-${minutesAgo}m`;
    const primary = preferOpenGeo ? openGeoSource : mapServicesSource;
    const fallbacks: RadarTileSource[] = [];
    if (preferOpenGeo) {
      fallbacks.push(mapServicesSource);
      if (region === "conus") fallbacks.push(buildIemFallbackSource(minutesAgo));
    } else if (openGeoSource) {
      fallbacks.push(openGeoSource);
    }
    return {
      id,
      label,
      minutesAgo,
      tileUrlTemplate: primary.url,
      wmsLayers: primary.layers,
      wmsTimeMode: primary.timeMode,
      fallbackSources: fallbacks,
    };
  });
}

function formatUtcIsoSeconds(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * Computes a WMS TIME parameter for a historical radar frame (`minutesAgo > 0`).
 * Returns undefined for the Live frame so NOAA returns its latest available scan.
 */
export function formatRadarWmsTime(
  minutesAgo: number,
  timeMode: "point" | "window",
  nowMs: number
): string | undefined {
  if (minutesAgo <= 0 || !Number.isFinite(nowMs)) return undefined;
  const anchorMs = Math.floor(nowMs / 300_000) * 300_000;
  const targetMs = anchorMs - minutesAgo * 60_000;
  if (timeMode === "point") {
    return formatUtcIsoSeconds(targetMs);
  }
  const startMs = targetMs - 6 * 60_000;
  const endMs = Math.min(nowMs, targetMs + 4 * 60_000);
  return `${formatUtcIsoSeconds(startMs)}/${formatUtcIsoSeconds(Math.max(startMs, endMs))}`;
}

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
