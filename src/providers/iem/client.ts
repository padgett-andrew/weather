import { z } from "zod";
import { fetchJson } from "@/providers/http";

export interface NexradFrame {
  readonly id: string;
  readonly label: string;
  readonly minutesAgo: number;
  readonly tileUrlTemplate: string;
}

/**
 * Iowa Environmental Mesonet (IEM) NEXRAD CONUS composite base reflectivity
 * (`nexrad-n0r`, which clips sub-5 dBZ clear-air ground clutter)
 * TMS/XYZ tile layers for a 50-minute animated loop (5-minute intervals).
 */
export const NEXRAD_LOOP_FRAMES: readonly NexradFrame[] = [
  { id: "m50m", label: "-50m", minutesAgo: 50, tileUrlTemplate: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m50m/{z}/{x}/{y}.png" },
  { id: "m45m", label: "-45m", minutesAgo: 45, tileUrlTemplate: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m45m/{z}/{x}/{y}.png" },
  { id: "m40m", label: "-40m", minutesAgo: 40, tileUrlTemplate: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m40m/{z}/{x}/{y}.png" },
  { id: "m35m", label: "-35m", minutesAgo: 35, tileUrlTemplate: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m35m/{z}/{x}/{y}.png" },
  { id: "m30m", label: "-30m", minutesAgo: 30, tileUrlTemplate: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m30m/{z}/{x}/{y}.png" },
  { id: "m25m", label: "-25m", minutesAgo: 25, tileUrlTemplate: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m25m/{z}/{x}/{y}.png" },
  { id: "m20m", label: "-20m", minutesAgo: 20, tileUrlTemplate: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m20m/{z}/{x}/{y}.png" },
  { id: "m15m", label: "-15m", minutesAgo: 15, tileUrlTemplate: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m15m/{z}/{x}/{y}.png" },
  { id: "m10m", label: "-10m", minutesAgo: 10, tileUrlTemplate: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m10m/{z}/{x}/{y}.png" },
  { id: "m05m", label: "-5m", minutesAgo: 5, tileUrlTemplate: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913-m05m/{z}/{x}/{y}.png" },
  { id: "live", label: "Live", minutesAgo: 0, tileUrlTemplate: "https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0r-900913/{z}/{x}/{y}.png" },
];

const spcOutlookGeoJsonSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(
    z.object({
      type: z.literal("Feature"),
      geometry: z.unknown().nullable(),
      properties: z
        .object({
          LABEL: z.string().optional(),
          LABEL2: z.string().optional(),
          DN: z.number().optional(),
          stroke: z.string().optional(),
          fill: z.string().optional(),
          VALID: z.string().optional(),
          EXPIRE: z.string().optional(),
          ISSUE: z.string().optional(),
        })
        .passthrough(),
    })
  ),
});

const lsrGeoJsonSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(
    z.object({
      type: z.literal("Feature"),
      geometry: z
        .object({
          type: z.literal("Point"),
          coordinates: z.tuple([z.number(), z.number()]),
        })
        .nullable()
        .optional(),
      properties: z
        .object({
          typetext: z.string().optional(),
          magnitude: z.union([z.number(), z.string()]).nullable().optional(),
          unit: z.string().nullable().optional(),
          city: z.string().optional(),
          county: z.string().optional(),
          state: z.string().optional(),
          valid: z.string().optional(),
          remark: z.string().nullable().optional(),
        })
        .passthrough(),
    })
  ),
});

const spcPointSchema = z.object({
  outlooks: z
    .array(
      z.object({
        day: z.number().optional(),
        threshold: z.string().optional(),
        category: z.string().optional(),
        utc_issue: z.string().optional(),
        utc_expire: z.string().optional(),
      })
    )
    .optional(),
});

export const LSR_RADIUS_MILES = 100;

const EARTH_RADIUS_MILES = 3958.7613;

export function haversineMiles(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface LocalStormReport {
  readonly type: string;
  readonly magnitude: string | null;
  readonly location: string;
  readonly validAt: string | null;
  readonly remark: string | null;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly distanceMiles?: number;
}

export interface SpcDayOutlookSummary {
  readonly day: number;
  readonly category: string;
  readonly issuedAt: string | null;
  readonly expiresAt: string | null;
}

export interface ConvectiveContextResult {
  readonly spcDay1Category: string | null;
  readonly spcOutlooks: readonly SpcDayOutlookSummary[];
  readonly spcDay1GeoJson: unknown | null;
  readonly localStormReports: readonly LocalStormReport[];
  readonly nexradFrames: readonly NexradFrame[];
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

export async function fetchIemConvectiveContext(
  lat: number,
  lon: number
): Promise<ConvectiveContextResult> {
  const fetchedAt = new Date().toISOString();
  const degradedSources: string[] = [];

  const [pointRes, geoRes, lsrRes] = await Promise.allSettled([
    fetchJson(
      "iem:spc-point",
      `https://mesonet.agron.iastate.edu/json/spcoutlook.py?lon=${lon.toFixed(4)}&lat=${lat.toFixed(4)}&last=1&day=1&cat=categorical`,
      { timeoutMs: 7000 }
    ),
    fetchJson(
      "spc:day1-geojson",
      "https://www.spc.noaa.gov/products/outlook/day1otlk_cat.nolyr.geojson",
      { timeoutMs: 7000 }
    ),
    fetchJson(
      "iem:lsr",
      "https://mesonet.agron.iastate.edu/geojson/lsr.geojson?hours=24",
      { timeoutMs: 7000 }
    ),
  ]);

  let spcDay1Category: string | null = null;
  const spcOutlooks: SpcDayOutlookSummary[] = [];

  if (pointRes.status === "fulfilled") {
    const parsed = spcPointSchema.safeParse(pointRes.value);
    if (parsed.success && parsed.data.outlooks) {
      for (const o of parsed.data.outlooks) {
        if (o.threshold) {
          spcOutlooks.push({
            day: o.day ?? 1,
            category: o.threshold,
            issuedAt: o.utc_issue ?? null,
            expiresAt: o.utc_expire ?? null,
          });
        }
      }
      spcDay1Category = spcOutlooks[0]?.category ?? "NONE";
    }
  } else {
    degradedSources.push(
      `IEM SPC Point Outlook (${pointRes.reason instanceof Error ? pointRes.reason.message : "unavailable"})`
    );
  }

  let spcDay1GeoJson: unknown | null = null;
  if (geoRes.status === "fulfilled") {
    const parsed = spcOutlookGeoJsonSchema.safeParse(geoRes.value);
    if (parsed.success) {
      spcDay1GeoJson = parsed.data;
    }
  } else {
    degradedSources.push(
      `SPC Day 1 Polygons (${geoRes.reason instanceof Error ? geoRes.reason.message : "unavailable"})`
    );
  }

  const localStormReports: LocalStormReport[] = [];
  if (lsrRes.status === "fulfilled") {
    const parsed = lsrGeoJsonSchema.safeParse(lsrRes.value);
    if (parsed.success) {
      const nearby: LocalStormReport[] = [];
      for (const f of parsed.data.features) {
        const featureLat = f.geometry?.coordinates[1];
        const featureLon = f.geometry?.coordinates[0];
        if (featureLat === undefined || featureLon === undefined) continue;

        const distanceMiles = haversineMiles(lat, lon, featureLat, featureLon);
        if (distanceMiles > LSR_RADIUS_MILES) continue;

        const p = f.properties;
        const mag =
          p.magnitude !== null && p.magnitude !== undefined && String(p.magnitude) !== ""
            ? `${p.magnitude}${p.unit ? ` ${p.unit}` : ""}`
            : null;
        nearby.push({
          type: p.typetext ?? "Report",
          magnitude: mag,
          location: [p.city, p.county, p.state].filter(Boolean).join(", ") || "Nearby",
          validAt: p.valid ?? null,
          remark: p.remark ?? null,
          lat: featureLat,
          lon: featureLon,
          distanceMiles: Math.round(distanceMiles),
        });
      }

      nearby.sort((a, b) => {
        const ta = a.validAt ? Date.parse(a.validAt) : Number.NaN;
        const tb = b.validAt ? Date.parse(b.validAt) : Number.NaN;
        const safeA = Number.isFinite(ta) ? ta : -Infinity;
        const safeB = Number.isFinite(tb) ? tb : -Infinity;
        return safeB - safeA;
      });

      localStormReports.push(...nearby.slice(0, 25));
    }
  } else {
    degradedSources.push(
      `IEM Local Storm Reports (${lsrRes.reason instanceof Error ? lsrRes.reason.message : "unavailable"})`
    );
  }

  return {
    spcDay1Category,
    spcOutlooks,
    spcDay1GeoJson,
    localStormReports,
    nexradFrames: NEXRAD_LOOP_FRAMES,
    degradedSources,
    fetchedAt,
  };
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
  if (LSR_TYPE_LABELS[key]) return LSR_TYPE_LABELS[key];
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
  if (SPC_CATEGORY_LABELS[upper]) return SPC_CATEGORY_LABELS[upper];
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
  const g = geometry as { type?: unknown; coordinates?: unknown; geometries?: unknown };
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
