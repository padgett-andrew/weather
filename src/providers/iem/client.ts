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

export interface ConvectiveContextResult {
  readonly spcDay1Category: string | null;
  readonly spcOutlooks: readonly SpcDayOutlookSummary[];
  readonly spcDay1GeoJson: unknown | null;
  readonly localStormReports: readonly LocalStormReport[];
  readonly nexradFrames: readonly NexradFrame[];
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : "unavailable";
}

function parseSpcPointResult(
  result: PromiseSettledResult<unknown>,
  degradedSources: string[]
): { spcDay1Category: string | null; spcOutlooks: SpcDayOutlookSummary[] } {
  const spcOutlooks: SpcDayOutlookSummary[] = [];
  if (result.status !== "fulfilled") {
    degradedSources.push(`IEM SPC Point Outlook (${errorMessage(result.reason)})`);
    return { spcDay1Category: null, spcOutlooks };
  }

  const parsed = spcPointSchema.safeParse(result.value);
  if (!parsed.success || !parsed.data.outlooks) {
    return { spcDay1Category: null, spcOutlooks };
  }
  for (const o of parsed.data.outlooks) {
    if (!o.threshold) continue;
    spcOutlooks.push({
      day: o.day ?? 1,
      category: o.threshold,
      issuedAt: o.utc_issue ?? null,
      expiresAt: o.utc_expire ?? null,
    });
  }
  return { spcDay1Category: spcOutlooks[0]?.category ?? "NONE", spcOutlooks };
}

function parseSpcGeoJsonResult(
  result: PromiseSettledResult<unknown>,
  degradedSources: string[]
): unknown | null {
  if (result.status !== "fulfilled") {
    degradedSources.push(`SPC Day 1 Polygons (${errorMessage(result.reason)})`);
    return null;
  }
  const parsed = spcOutlookGeoJsonSchema.safeParse(result.value);
  return parsed.success ? parsed.data : null;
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
  if (!parsed.success) return [];

  const nearby: LocalStormReport[] = [];
  for (const f of parsed.data.features) {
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
    fetchJson("iem:lsr", "https://mesonet.agron.iastate.edu/geojson/lsr.geojson?hours=24", {
      timeoutMs: 7000,
    }),
  ]);

  const { spcDay1Category, spcOutlooks } = parseSpcPointResult(pointRes, degradedSources);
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
