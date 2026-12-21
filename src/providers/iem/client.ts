import { z } from "zod";
import type { LocalStormReport, NexradFrame, SpcDayOutlookSummary } from "@/lib/types/weather";
import { fetchJson, getNwsUserAgent } from "@/providers/http";
import {
  buildRadarLoopFrames,
  haversineMiles,
  LSR_RADIUS_MILES,
} from "@/services/domain/convective-format";
import { deriveSpcDay1FromGeoJson } from "@/services/domain/spc-outlook";

const SPC_DAY1_GEOJSON_URL = "https://www.spc.noaa.gov/products/outlook/day1otlk_cat.nolyr.geojson";
const NOAA_SPC_DAY1_MAPSERVER_URL =
  "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/SPC_wx_outlks/MapServer/1/query";
const NOAA_LSR_MAPSERVER_URL =
  "https://mapservices.weather.noaa.gov/vector/rest/services/obs/nws_local_storm_reports/MapServer/0/query";
const IEM_LSR_FALLBACK_URL = "https://mesonet.agron.iastate.edu/geojson/lsr.geojson?hours=24";

const optionalStr = z.string().nullable().optional();
const optionalNum = z.number().nullable().optional();

const spcFeaturePropsSchema = z
  .object({
    LABEL: optionalStr,
    LABEL2: optionalStr,
    DN: optionalNum,
    stroke: optionalStr,
    fill: optionalStr,
    VALID: optionalStr,
    EXPIRE: optionalStr,
    ISSUE: optionalStr,
    VALID_ISO: optionalStr,
    EXPIRE_ISO: optionalStr,
    ISSUE_ISO: optionalStr,
    label: optionalStr,
    label2: optionalStr,
    dn: optionalNum,
    valid: optionalStr,
    expire: optionalStr,
    issue: optionalStr,
  })
  .passthrough();

const spcOutlookGeoJsonSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(
    z.object({
      type: z.literal("Feature"),
      geometry: z.unknown().nullable(),
      properties: spcFeaturePropsSchema.nullable().optional(),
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
          // Official NOAA nws_local_storm_reports fields
          descript: optionalStr,
          units: optionalStr,
          loc_desc: optionalStr,
          lsr_validtime: optionalNum,
          valid_time: optionalStr,
          remarks: optionalStr,
          // IEM lsr.geojson fallback fields
          typetext: optionalStr,
          magnitude: z.union([z.number(), z.string()]).nullable().optional(),
          unit: optionalStr,
          city: optionalStr,
          county: optionalStr,
          state: optionalStr,
          valid: optionalStr,
          remark: optionalStr,
        })
        .passthrough()
        .nullable()
        .optional(),
    })
  ),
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

const UNKNOWN_MAG_TOKENS = new Set(["", "UNK", "NONE", "N/A"]);

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : "unavailable";
}

function normalizeSpcGeoJson(parsed: SpcOutlookGeoJson): SpcOutlookGeoJson {
  return {
    type: "FeatureCollection",
    features: parsed.features.map((f) => {
      const p = f.properties ?? {};
      const label = p.LABEL ?? p.label ?? undefined;
      const label2 = p.LABEL2 ?? p.label2 ?? undefined;
      const dn = p.DN ?? p.dn ?? undefined;
      const valid = p.VALID ?? p.valid ?? undefined;
      const expire = p.EXPIRE ?? p.expire ?? undefined;
      const issue = p.ISSUE ?? p.issue ?? undefined;
      return {
        type: "Feature",
        geometry: f.geometry,
        properties: {
          ...p,
          ...(label !== undefined ? { LABEL: label } : {}),
          ...(label2 !== undefined ? { LABEL2: label2 } : {}),
          ...(dn !== undefined ? { DN: dn } : {}),
          ...(valid !== undefined ? { VALID: valid } : {}),
          ...(expire !== undefined ? { EXPIRE: expire } : {}),
          ...(issue !== undefined ? { ISSUE: issue } : {}),
        },
      };
    }),
  };
}

function normalizeLsrValidTime(fields: {
  lsr_validtime?: number | null;
  valid?: string | null;
  valid_time?: string | null;
}): string | null {
  if (typeof fields.lsr_validtime === "number" && Number.isFinite(fields.lsr_validtime)) {
    return new Date(fields.lsr_validtime).toISOString();
  }
  const raw = fields.valid?.trim() || fields.valid_time?.trim() || "";
  if (!raw) return null;
  const normalized = raw.replace(" ", "T").replace(/\+00(?::00)?$/, "Z");
  return Number.isFinite(Date.parse(normalized)) ? normalized : raw;
}

function formatLsrMagnitudeField(
  magnitude: number | string | null | undefined,
  unit: string | null | undefined
): string | null {
  if (magnitude === null || magnitude === undefined) return null;
  const magStr = String(magnitude).trim();
  if (UNKNOWN_MAG_TOKENS.has(magStr.toUpperCase())) return null;
  const unitStr = unit?.trim() ?? "";
  const cleanUnit = UNKNOWN_MAG_TOKENS.has(unitStr.toUpperCase()) ? "" : unitStr;
  return cleanUnit ? `${magStr} ${cleanUnit}` : magStr;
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

    const p = f.properties ?? {};
    const type = p.descript?.trim() || p.typetext?.trim() || "Report";
    const magnitude = formatLsrMagnitudeField(p.magnitude, p.units ?? p.unit);
    const locationParts = p.loc_desc?.trim()
      ? [p.loc_desc.trim(), p.state?.trim()]
      : [p.city?.trim(), p.county?.trim(), p.state?.trim()];
    const location = locationParts.filter(Boolean).join(", ") || "Nearby";
    const remark = (p.remarks ?? p.remark)?.trim() || null;

    nearby.push({
      type,
      magnitude,
      location,
      validAt: normalizeLsrValidTime(p),
      remark,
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

function buildLsrBboxParam(lat: number, lon: number): string {
  const dLat = 1.8;
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const dLon = Math.min(15, 1.8 / cosLat);
  const xmin = Math.max(-179.9, lon - dLon).toFixed(2);
  const ymin = Math.max(-85, lat - dLat).toFixed(2);
  const xmax = Math.min(179.9, lon + dLon).toFixed(2);
  const ymax = Math.min(85, lat + dLat).toFixed(2);
  return `${xmin},${ymin},${xmax},${ymax}`;
}

export async function fetchSpcDay1GeoJson(): Promise<SpcOutlookGeoJson> {
  const headers = { "User-Agent": getNwsUserAgent() };
  try {
    const raw = await fetchJson("spc:day1-geojson", SPC_DAY1_GEOJSON_URL, {
      timeoutMs: 7000,
      headers,
    });
    const parsed = spcOutlookGeoJsonSchema.safeParse(raw);
    if (!parsed.success) throw new Error("invalid payload");
    return normalizeSpcGeoJson(parsed.data);
  } catch (primaryErr) {
    const params = new URLSearchParams({
      where: "1=1",
      outFields: "dn,label,label2,valid,expire,issue,stroke,fill",
      outSR: "4326",
      f: "geojson",
    });
    try {
      const fallbackRaw = await fetchJson(
        "noaa:spc-day1-geojson",
        `${NOAA_SPC_DAY1_MAPSERVER_URL}?${params.toString()}`,
        { timeoutMs: 7000, retries: 0, headers }
      );
      const parsed = spcOutlookGeoJsonSchema.safeParse(fallbackRaw);
      if (!parsed.success) throw new Error("invalid payload");
      return normalizeSpcGeoJson(parsed.data);
    } catch {
      throw primaryErr;
    }
  }
}

async function fetchNwsLocalStormReports(lat: number, lon: number): Promise<NationwideLsrGeoJson> {
  const params = new URLSearchParams({
    where: "1=1",
    geometry: buildLsrBboxParam(lat, lon),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "descript,magnitude,units,loc_desc,state,lsr_validtime,valid_time,remarks",
    outSR: "4326",
    f: "geojson",
  });
  const raw = await fetchJson("noaa:lsr", `${NOAA_LSR_MAPSERVER_URL}?${params.toString()}`, {
    timeoutMs: 7000,
    headers: { "User-Agent": getNwsUserAgent() },
  });
  const parsed = lsrGeoJsonSchema.safeParse(raw);
  if (!parsed.success) throw new Error("invalid payload");
  return parsed.data;
}

export async function fetchNationwideLsrGeoJson(): Promise<NationwideLsrGeoJson> {
  const raw = await fetchJson("iem:lsr", IEM_LSR_FALLBACK_URL, {
    timeoutMs: 4000,
    retries: 0,
  });
  const parsed = lsrGeoJsonSchema.safeParse(raw);
  if (!parsed.success) throw new Error("invalid payload");
  return parsed.data;
}

async function fetchLocalStormReportsWithFallback(
  lat: number,
  lon: number,
  nationwideFeeds?: NationwideConvectiveFeeds
): Promise<NationwideLsrGeoJson> {
  try {
    return await fetchNwsLocalStormReports(lat, lon);
  } catch (noaaErr) {
    try {
      return nationwideFeeds
        ? await nationwideFeeds.getNationwideLsrGeoJson()
        : await fetchNationwideLsrGeoJson();
    } catch {
      throw noaaErr;
    }
  }
}

function parseSpcGeoJsonResult(
  result: PromiseSettledResult<unknown>,
  degradedSources: string[]
): SpcOutlookGeoJson | null {
  if (result.status !== "fulfilled") {
    degradedSources.push(`SPC Day 1 Outlook (${errorMessage(result.reason)})`);
    return null;
  }
  const parsed = spcOutlookGeoJsonSchema.safeParse(result.value);
  if (!parsed.success) {
    degradedSources.push("SPC Day 1 Outlook (invalid payload)");
    return null;
  }
  return normalizeSpcGeoJson(parsed.data);
}

function parseNearbyLsrs(
  result: PromiseSettledResult<unknown>,
  lat: number,
  lon: number,
  degradedSources: string[]
): LocalStormReport[] {
  if (result.status !== "fulfilled") {
    degradedSources.push(`NWS Local Storm Reports (${errorMessage(result.reason)})`);
    return [];
  }
  const parsed = lsrGeoJsonSchema.safeParse(result.value);
  if (!parsed.success) {
    degradedSources.push("NWS Local Storm Reports (invalid payload)");
    return [];
  }
  return filterNearbyLsrs(parsed.data, lat, lon);
}

export async function fetchIemConvectiveContext(
  lat: number,
  lon: number,
  nationwideFeeds?: NationwideConvectiveFeeds,
  nowMs = Date.now()
): Promise<ConvectiveContextResult> {
  const fetchedAt = new Date(nowMs).toISOString();
  const degradedSources: string[] = [];

  const [geoRes, lsrRes] = await Promise.allSettled([
    nationwideFeeds ? nationwideFeeds.getSpcDay1GeoJson() : fetchSpcDay1GeoJson(),
    fetchLocalStormReportsWithFallback(lat, lon, nationwideFeeds),
  ]);

  const spcDay1GeoJson = parseSpcGeoJsonResult(geoRes, degradedSources);
  const { spcDay1Category, spcOutlooks } = spcDay1GeoJson
    ? deriveSpcDay1FromGeoJson(spcDay1GeoJson, lat, lon, nowMs)
    : { spcDay1Category: null, spcOutlooks: [] };
  const localStormReports = parseNearbyLsrs(lsrRes, lat, lon, degradedSources);

  return {
    spcDay1Category,
    spcOutlooks,
    spcDay1GeoJson,
    localStormReports,
    nexradFrames: buildRadarLoopFrames(lat, lon),
    degradedSources,
    fetchedAt,
  };
}
