import { z } from "zod";
import type { LocalStormReport, NexradFrame, SpcDayOutlookSummary } from "@/lib/types/weather";
import { fetchJson } from "@/providers/http";
import {
  haversineMiles,
  LSR_RADIUS_MILES,
  NEXRAD_LOOP_FRAMES,
} from "@/services/domain/convective-format";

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

export type SpcOutlookGeoJson = z.infer<typeof spcOutlookGeoJsonSchema>;
export type NationwideLsrGeoJson = z.infer<typeof lsrGeoJsonSchema>;

export interface ConvectiveContextResult {
  readonly spcDay1Category: string | null;
  readonly spcOutlooks: readonly SpcDayOutlookSummary[];
  readonly spcDay1GeoJson: unknown | null;
  readonly localStormReports: readonly LocalStormReport[];
  readonly nexradFrames: readonly NexradFrame[];
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

export interface NationwideConvectiveFeeds {
  readonly getSpcDay1GeoJson: () => Promise<SpcOutlookGeoJson>;
  readonly getNationwideLsrGeoJson: () => Promise<NationwideLsrGeoJson>;
}

const SPC_RISK_RANK: Record<string, number> = {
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

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : "unavailable";
}

function isExpiredOutlook(utcExpire: string | undefined, nowMs: number): boolean {
  if (!utcExpire) return false;
  const expireMs = Date.parse(utcExpire);
  return Number.isFinite(expireMs) && expireMs <= nowMs;
}

function parseSpcPointResult(
  result: PromiseSettledResult<unknown>,
  degradedSources: string[],
  nowMs: number
): { spcDay1Category: string | null; spcOutlooks: SpcDayOutlookSummary[] } {
  const spcOutlooks: SpcDayOutlookSummary[] = [];
  if (result.status !== "fulfilled") {
    degradedSources.push(`IEM SPC Point Outlook (${errorMessage(result.reason)})`);
    return { spcDay1Category: null, spcOutlooks };
  }

  const parsed = spcPointSchema.safeParse(result.value);
  if (!parsed.success || !parsed.data.outlooks) {
    degradedSources.push("IEM SPC Point Outlook (invalid payload)");
    return { spcDay1Category: null, spcOutlooks };
  }
  for (const o of parsed.data.outlooks) {
    if (!o.threshold) continue;
    if (isExpiredOutlook(o.utc_expire, nowMs)) continue;
    spcOutlooks.push({
      day: o.day ?? 1,
      category: o.threshold,
      issuedAt: o.utc_issue ?? null,
      expiresAt: o.utc_expire ?? null,
    });
  }

  let bestCategory: string | null = null;
  let bestRank = -1;
  for (const o of spcOutlooks) {
    if (o.day !== 1) continue;
    const rank = spcRiskRank(o.category);
    if (rank > bestRank) {
      bestRank = rank;
      bestCategory = o.category;
    }
  }
  return { spcDay1Category: bestCategory ?? "NONE", spcOutlooks };
}

function parseSpcGeoJsonResult(
  result: PromiseSettledResult<unknown>,
  degradedSources: string[]
): SpcOutlookGeoJson | null {
  if (result.status !== "fulfilled") {
    degradedSources.push(`SPC Day 1 Polygons (${errorMessage(result.reason)})`);
    return null;
  }
  const parsed = spcOutlookGeoJsonSchema.safeParse(result.value);
  if (!parsed.success) {
    degradedSources.push("SPC Day 1 Polygons (invalid payload)");
    return null;
  }
  return parsed.data;
}

function filterNearbyLsrs(
  data: NationwideLsrGeoJson,
  lat: number,
  lon: number
): LocalStormReport[] {
  const nearby: LocalStormReport[] = [];
  for (const f of data.features) {
    const featureLat = f.geometry?.coordinates[1];
    const featureLon = f.geometry?.coordinates[0];
    if (featureLat === undefined || featureLon === undefined) continue;

    const distanceMiles = haversineMiles(lat, lon, featureLat, featureLon);
    if (distanceMiles > LSR_RADIUS_MILES) continue;

    const p = f.properties;
    const hasMag = p.magnitude !== null && p.magnitude !== undefined && String(p.magnitude) !== "";
    nearby.push({
      type: p.typetext ?? "Report",
      magnitude: hasMag ? `${p.magnitude}${p.unit ? ` ${p.unit}` : ""}` : null,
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
    return (Number.isFinite(tb) ? tb : -Infinity) - (Number.isFinite(ta) ? ta : -Infinity);
  });

  return nearby.slice(0, 25);
}

function parseNearbyLsrs(
  result: PromiseSettledResult<unknown>,
  lat: number,
  lon: number,
  degradedSources: string[]
): LocalStormReport[] {
  if (result.status !== "fulfilled") {
    degradedSources.push(`IEM Local Storm Reports (${errorMessage(result.reason)})`);
    return [];
  }
  const parsed = lsrGeoJsonSchema.safeParse(result.value);
  if (!parsed.success) {
    degradedSources.push("IEM Local Storm Reports (invalid payload)");
    return [];
  }
  return filterNearbyLsrs(parsed.data, lat, lon);
}

export async function fetchSpcDay1GeoJson(): Promise<SpcOutlookGeoJson> {
  const raw = await fetchJson(
    "spc:day1-geojson",
    "https://www.spc.noaa.gov/products/outlook/day1otlk_cat.nolyr.geojson",
    { timeoutMs: 7000 }
  );
  const parsed = spcOutlookGeoJsonSchema.safeParse(raw);
  if (!parsed.success) throw new Error("invalid payload");
  return parsed.data;
}

export async function fetchNationwideLsrGeoJson(): Promise<NationwideLsrGeoJson> {
  const raw = await fetchJson(
    "iem:lsr",
    "https://mesonet.agron.iastate.edu/geojson/lsr.geojson?hours=24",
    { timeoutMs: 7000 }
  );
  const parsed = lsrGeoJsonSchema.safeParse(raw);
  if (!parsed.success) throw new Error("invalid payload");
  return parsed.data;
}

export async function fetchIemConvectiveContext(
  lat: number,
  lon: number,
  nationwideFeeds?: NationwideConvectiveFeeds,
  nowMs = Date.now()
): Promise<ConvectiveContextResult> {
  const fetchedAt = new Date(nowMs).toISOString();
  const degradedSources: string[] = [];

  const [pointRes, geoRes, lsrRes] = await Promise.allSettled([
    fetchJson(
      "iem:spc-point",
      `https://mesonet.agron.iastate.edu/json/spcoutlook.py?lon=${lon.toFixed(4)}&lat=${lat.toFixed(4)}&last=1&day=1&cat=categorical`,
      { timeoutMs: 7000 }
    ),
    nationwideFeeds ? nationwideFeeds.getSpcDay1GeoJson() : fetchSpcDay1GeoJson(),
    nationwideFeeds ? nationwideFeeds.getNationwideLsrGeoJson() : fetchNationwideLsrGeoJson(),
  ]);

  const { spcDay1Category, spcOutlooks } = parseSpcPointResult(pointRes, degradedSources, nowMs);
  const spcDay1GeoJson = parseSpcGeoJsonResult(geoRes, degradedSources);
  const localStormReports = parseNearbyLsrs(lsrRes, lat, lon, degradedSources);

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
