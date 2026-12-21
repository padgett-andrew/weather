import { z } from "zod";
import type {
  WinterGeoJsonGeometry,
  WinterPrecipZoneKind,
  WpcChartCenterFeature,
  WpcChartFrontFeature,
  WpcChartPrecipFeature,
  WpcStormDay,
} from "@/lib/types/dashboard";
import { fetchJson, getNwsUserAgent } from "@/providers/http";

const CHART_BASE =
  "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/natl_fcst_wx_chart/MapServer";

const CHART_DAY_OFFSET: Record<WpcStormDay, number> = { 1: 0, 2: 12, 3: 24 };

const coordSchema = z.array(z.number()).min(2);
const winterGeoJsonGeometrySchema: z.ZodType<WinterGeoJsonGeometry> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("Point"), coordinates: coordSchema }),
  z.object({ type: z.literal("LineString"), coordinates: z.array(coordSchema) }),
  z.object({ type: z.literal("MultiLineString"), coordinates: z.array(z.array(coordSchema)) }),
  z.object({ type: z.literal("Polygon"), coordinates: z.array(z.array(coordSchema)) }),
  z.object({
    type: z.literal("MultiPolygon"),
    coordinates: z.array(z.array(z.array(coordSchema))),
  }),
]);

export const noaaGeoJsonCollectionSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(
    z.object({
      geometry: winterGeoJsonGeometrySchema.nullable().optional(),
      properties: z.record(z.string(), z.unknown()).nullable().optional(),
    })
  ),
});

export type NoaaGeoJsonCollection = z.infer<typeof noaaGeoJsonCollectionSchema>;

export interface WpcForecastChartResult {
  readonly centers: readonly WpcChartCenterFeature[];
  readonly fronts: readonly WpcChartFrontFeature[];
  readonly precip: readonly WpcChartPrecipFeature[];
  readonly partialFailure: boolean;
}

export function buildNoaaGeoJsonQueryUrl(
  baseUrl: string,
  layerId: number,
  bbox: string,
  outFields: string
): string {
  const params = new URLSearchParams({
    where: "1=1",
    geometry: bbox,
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields,
    returnGeometry: "true",
    maxAllowableOffset: "0.05",
    geometryPrecision: "3",
    outSR: "4326",
    f: "geojson",
  });
  return `${baseUrl}/${layerId}/query?${params.toString()}`;
}

function parseFrontKind(feat: string): WpcChartFrontFeature["kind"] {
  const lower = feat.toLowerCase();
  if (lower.includes("cold")) return "cold";
  if (lower.includes("warm")) return "warm";
  if (lower.includes("occluded")) return "occluded";
  if (lower.includes("trough")) return "trough";
  return "stationary";
}

async function queryChartLayer(
  tag: string,
  layerId: number,
  bbox: string
): Promise<NoaaGeoJsonCollection> {
  const url = buildNoaaGeoJsonQueryUrl(CHART_BASE, layerId, bbox, "feat,popupconte");
  const raw = await fetchJson(tag, url, {
    timeoutMs: 9000,
    headers: { "User-Agent": getNwsUserAgent() },
  });
  return noaaGeoJsonCollectionSchema.parse(raw);
}

function parseChartCenters(
  res: PromiseSettledResult<NoaaGeoJsonCollection>,
  day: WpcStormDay
): WpcChartCenterFeature[] {
  if (res.status !== "fulfilled") return [];
  const centers: WpcChartCenterFeature[] = [];
  for (const f of res.value.features) {
    if (f.geometry?.type !== "Point") continue;
    const [cLon, cLat] = f.geometry.coordinates;
    if (cLon === undefined || cLat === undefined) continue;
    const feat = String(f.properties?.feat ?? "");
    const popup = String(f.properties?.popupconte ?? "");
    const pMatch = /\b(9\d{2}|10\d{2})\b/.exec(popup);
    centers.push({
      kind: feat.toLowerCase().includes("high") ? "high" : "low",
      day,
      pressureHpa: pMatch ? Number(pMatch[1]) : null,
      lat: cLat,
      lon: cLon,
    });
  }
  return centers;
}

function parseChartFronts(
  res: PromiseSettledResult<NoaaGeoJsonCollection>,
  day: WpcStormDay
): WpcChartFrontFeature[] {
  if (res.status !== "fulfilled") return [];
  const fronts: WpcChartFrontFeature[] = [];
  for (const f of res.value.features) {
    if (
      !f.geometry ||
      (f.geometry.type !== "LineString" && f.geometry.type !== "MultiLineString")
    ) {
      continue;
    }
    const feat = String(f.properties?.feat ?? "Front");
    fronts.push({
      kind: parseFrontKind(feat),
      day,
      label: feat.replace(/\s+Valid$/i, ""),
      geometry: f.geometry,
    });
  }
  return fronts;
}

function parseChartPrecip(
  results: readonly PromiseSettledResult<NoaaGeoJsonCollection>[],
  specs: readonly { kind: WinterPrecipZoneKind; layer: number; label: string }[],
  day: WpcStormDay
): { precip: WpcChartPrecipFeature[]; failed: boolean } {
  const precip: WpcChartPrecipFeature[] = [];
  let failed = false;
  results.forEach((res, idx) => {
    const spec = specs[idx]!;
    if (res.status !== "fulfilled") {
      failed = true;
      return;
    }
    for (const f of res.value.features) {
      if (!f.geometry || (f.geometry.type !== "Polygon" && f.geometry.type !== "MultiPolygon")) {
        continue;
      }
      precip.push({ kind: spec.kind, day, label: spec.label, geometry: f.geometry });
    }
  });
  return { precip, failed };
}

export async function fetchWpcForecastChart(
  bbox: string,
  day: WpcStormDay
): Promise<WpcForecastChartResult> {
  const off = CHART_DAY_OFFSET[day];
  const precipSpecs: readonly { kind: WinterPrecipZoneKind; layer: number; label: string }[] = [
    { kind: "rain", layer: off + 4, label: "Rain" },
    { kind: "mix", layer: off + 5, label: "Rain / Snow Mix" },
    { kind: "snow", layer: off + 6, label: "Snow" },
    { kind: "freezingRain", layer: off + 10, label: "Freezing Rain" },
    { kind: "heavySnow", layer: off + 11, label: "Heavy Snow" },
  ];

  const [centersRes, frontsRes, ...precipRes] = await Promise.allSettled([
    queryChartLayer("wpc:chart-centers", off + 1, bbox),
    queryChartLayer("wpc:chart-fronts", off + 2, bbox),
    ...precipSpecs.map((s) => queryChartLayer(`wpc:chart-${s.kind}`, s.layer, bbox)),
  ]);

  const centers = parseChartCenters(centersRes, day);
  const fronts = parseChartFronts(frontsRes, day);
  const { precip, failed: precipFailed } = parseChartPrecip(precipRes, precipSpecs, day);
  const partialFailure =
    centersRes.status === "rejected" || frontsRes.status === "rejected" || precipFailed;

  return { centers, fronts, precip, partialFailure };
}
