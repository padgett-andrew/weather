import type { SpcDayOutlookSummary } from "@/lib/types/weather";

/**
 * Pure SPC Day 1 convective outlook point-in-polygon evaluation.
 * Derives a location's active Day 1 risk category directly from official
 * NOAA/SPC GeoJSON polygons without relying on third-party point lookup APIs.
 */

const SPC_RISK_RANK: Readonly<Record<string, number>> = {
  NONE: 0,
  "NO THUNDERSTORM": 0,
  "NO THUNDERSTORMS": 0,
  "NO TSTM": 0,
  "NO SEVERE": 0,
  TSTM: 1,
  "GENERAL THUNDERSTORMS": 1,
  "GENERAL THUNDERSTORMS RISK": 1,
  MRGL: 2,
  "MARGINAL RISK": 2,
  SLGT: 3,
  "SLIGHT RISK": 3,
  ENH: 4,
  "ENHANCED RISK": 4,
  MDT: 5,
  "MODERATE RISK": 5,
  HIGH: 6,
  "HIGH RISK": 6,
};

function spcRiskRank(category: string): number {
  const upper = category.trim().toUpperCase();
  return SPC_RISK_RANK[upper] ?? (upper ? 1 : 0);
}

function pointInRing(lon: number, lat: number, ring: unknown): boolean {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const pi = ring[i];
    const pj = ring[j];
    if (!Array.isArray(pi) || !Array.isArray(pj)) continue;
    const xi = pi[0];
    const yi = pi[1];
    const xj = pj[0];
    const yj = pj[1];
    if (
      typeof xi !== "number" ||
      typeof yi !== "number" ||
      typeof xj !== "number" ||
      typeof yj !== "number" ||
      !Number.isFinite(xi) ||
      !Number.isFinite(yi) ||
      !Number.isFinite(xj) ||
      !Number.isFinite(yj)
    ) {
      continue;
    }
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInPolygonRings(lon: number, lat: number, rings: unknown): boolean {
  if (!Array.isArray(rings) || rings.length === 0) return false;
  if (!pointInRing(lon, lat, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lon, lat, rings[i])) return false;
  }
  return true;
}

function pointInGeoJsonGeometry(lon: number, lat: number, geometry: unknown): boolean {
  if (!geometry || typeof geometry !== "object") return false;
  const g = geometry as { type?: unknown; coordinates?: unknown; geometries?: unknown };
  if (g.type === "Polygon") {
    return pointInPolygonRings(lon, lat, g.coordinates);
  }
  if (g.type === "MultiPolygon") {
    return (
      Array.isArray(g.coordinates) &&
      g.coordinates.some((poly) => pointInPolygonRings(lon, lat, poly))
    );
  }
  if (g.type === "GeometryCollection") {
    return (
      Array.isArray(g.geometries) &&
      g.geometries.some((child) => pointInGeoJsonGeometry(lon, lat, child))
    );
  }
  return false;
}

function parseSpcCompactTime(raw: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z`;
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

function parseSpcTimestamp(isoCandidate: unknown, compactCandidate: unknown): string | null {
  if (typeof isoCandidate === "string" && isoCandidate.trim()) {
    const trimmed = isoCandidate.trim();
    if (Number.isFinite(Date.parse(trimmed))) return trimmed;
  }
  if (typeof compactCandidate === "string" && compactCandidate.trim()) {
    const trimmed = compactCandidate.trim();
    const compact = parseSpcCompactTime(trimmed);
    if (compact) return compact;
    if (Number.isFinite(Date.parse(trimmed))) return trimmed;
  }
  return null;
}

function isExpiredIso(iso: string | null, nowMs: number): boolean {
  if (!iso) return false;
  const expireMs = Date.parse(iso);
  return Number.isFinite(expireMs) && expireMs <= nowMs;
}

function readPropString(props: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const val = props[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return null;
}

function evaluateSpcFeature(
  rawFeature: unknown,
  lat: number,
  lon: number,
  nowMs: number
): { summary: SpcDayOutlookSummary; rank: number } | null {
  if (!rawFeature || typeof rawFeature !== "object") return null;
  const f = rawFeature as { geometry?: unknown; properties?: unknown };
  if (!f.properties || typeof f.properties !== "object") return null;
  const props = f.properties as Record<string, unknown>;

  const category = readPropString(props, "LABEL", "label", "LABEL2", "label2");
  if (!category) return null;
  const rank = spcRiskRank(category);
  if (rank <= 0) return null;

  const issuedAt = parseSpcTimestamp(
    props.ISSUE_ISO ?? props.issue_iso,
    props.ISSUE ?? props.issue
  );
  const expiresAt = parseSpcTimestamp(
    props.EXPIRE_ISO ?? props.expire_iso,
    props.EXPIRE ?? props.expire
  );
  if (isExpiredIso(expiresAt, nowMs)) return null;
  if (!pointInGeoJsonGeometry(lon, lat, f.geometry)) return null;

  return { summary: { day: 1, category, issuedAt, expiresAt }, rank };
}

export function deriveSpcDay1FromGeoJson(
  geoJson: unknown,
  lat: number,
  lon: number,
  nowMs: number
): { spcDay1Category: string; spcOutlooks: SpcDayOutlookSummary[] } {
  const spcOutlooks: SpcDayOutlookSummary[] = [];
  if (!geoJson || typeof geoJson !== "object") {
    return { spcDay1Category: "NONE", spcOutlooks };
  }
  const features = (geoJson as { features?: unknown }).features;
  if (!Array.isArray(features)) {
    return { spcDay1Category: "NONE", spcOutlooks };
  }

  let bestCategory: string | null = null;
  let bestRank = 0;

  for (const rawFeature of features) {
    const evaluated = evaluateSpcFeature(rawFeature, lat, lon, nowMs);
    if (!evaluated) continue;
    spcOutlooks.push(evaluated.summary);
    if (evaluated.rank > bestRank) {
      bestRank = evaluated.rank;
      bestCategory = evaluated.summary.category;
    }
  }

  return { spcDay1Category: bestCategory ?? "NONE", spcOutlooks };
}
