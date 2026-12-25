import type {
  RegionalSnowPoint,
  WinterGeoJsonGeometry,
  WinterMapApiResponse,
  WinterPrecipZoneKind,
  WpcChartPrecipFeature,
  WpcPointOdds,
  WpcProbBandFeature,
  WpcStormDay,
  WpcWsoFeature,
} from "@/lib/types/dashboard";
import { fetchJson, getNwsUserAgent } from "@/providers/http";
import {
  buildNoaaGeoJsonQueryUrl,
  fetchWpcForecastChart,
  type NoaaGeoJsonCollection,
  noaaGeoJsonCollectionSchema,
} from "./forecast-chart";
import { fetchRegionalSnowGrid } from "./regional-grid";

const PWPF_BASE =
  "https://mapservices.weather.noaa.gov/vector/rest/services/precip/wpc_prob_winter_precip/MapServer";
const WSO_BASE =
  "https://mapservices.weather.noaa.gov/experimental/rest/services/wpc_winter_storm_outlook/MapServer";

const PWPF_DAY_LAYERS: Record<
  WpcStormDay,
  { snow4: number; snow8: number; snow12: number; ice025: number }
> = {
  1: { snow4: 1, snow8: 2, snow12: 3, ice025: 4 },
  2: { snow4: 6, snow8: 7, snow12: 8, ice025: 9 },
  3: { snow4: 11, snow8: 12, snow12: 13, ice025: 14 },
};

const PRECIP_PRIORITY: Record<WinterPrecipZoneKind, number> = {
  rain: 1,
  mix: 2,
  snow: 3,
  freezingRain: 4,
  heavySnow: 5,
};

function buildBboxParam(lat: number, lon: number): string {
  const xmin = Math.max(-179.9, lon - 7.5).toFixed(2);
  const ymin = Math.max(-85, lat - 5.5).toFixed(2);
  const xmax = Math.min(179.9, lon + 7.5).toFixed(2);
  const ymax = Math.min(85, lat + 5.5).toFixed(2);
  return `${xmin},${ymin},${xmax},${ymax}`;
}

async function queryNoaaGeoJson(
  providerTag: string,
  baseUrl: string,
  layerId: number,
  bbox: string,
  outFields: string
): Promise<NoaaGeoJsonCollection> {
  const url = buildNoaaGeoJsonQueryUrl(baseUrl, layerId, bbox, outFields);
  const raw = await fetchJson(providerTag, url, {
    timeoutMs: 9000,
    headers: { "User-Agent": getNwsUserAgent() },
  });
  return noaaGeoJsonCollectionSchema.parse(raw);
}

function pointInRing(lon: number, lat: number, ring: readonly (readonly number[])[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]?.[0];
    const yi = ring[i]?.[1];
    const xj = ring[j]?.[0];
    const yj = ring[j]?.[1];
    if (xi === undefined || yi === undefined || xj === undefined || yj === undefined) continue;
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInPolygon(
  lon: number,
  lat: number,
  rings: readonly (readonly (readonly number[])[])[]
): boolean {
  const outer = rings[0];
  if (!outer || !pointInRing(lon, lat, outer)) return false;
  for (let i = 1; i < rings.length; i++) {
    const hole = rings[i];
    if (hole && pointInRing(lon, lat, hole)) return false;
  }
  return true;
}

export function pointInWinterGeometry(
  lon: number,
  lat: number,
  geometry: WinterGeoJsonGeometry
): boolean {
  if (geometry.type === "Polygon") return pointInPolygon(lon, lat, geometry.coordinates);
  if (geometry.type === "MultiPolygon") {
    return geometry.coordinates.some((poly) => pointInPolygon(lon, lat, poly));
  }
  return false;
}

function parsePwpfRisk(attrs: Record<string, unknown>): {
  riskLevel: 1 | 2 | 3;
  label: string;
  probRangeText: string;
} {
  const dn = typeof attrs.dn === "number" ? attrs.dn : Number(attrs.dn);
  const lower = typeof attrs.outlook === "string" ? attrs.outlook.toLowerCase() : "";
  if (dn === 3 || lower.includes("high") || lower.includes("70")) {
    return { riskLevel: 3, label: "High", probRangeText: "70–100%" };
  }
  if (dn === 2 || lower.includes("moderate") || lower.includes("mdt") || lower.includes("40")) {
    return { riskLevel: 2, label: "Moderate", probRangeText: "40–69%" };
  }
  return { riskLevel: 1, label: "Slight", probRangeText: "10–39%" };
}

function toPwpfBands(
  collection: NoaaGeoJsonCollection,
  threshold: WpcProbBandFeature["threshold"],
  day: WpcStormDay
): WpcProbBandFeature[] {
  const out: WpcProbBandFeature[] = [];
  for (const f of collection.features) {
    if (!f.geometry || (f.geometry.type !== "Polygon" && f.geometry.type !== "MultiPolygon")) {
      continue;
    }
    const attrs = f.properties ?? {};
    const { riskLevel, label, probRangeText } = parsePwpfRisk(attrs);
    out.push({
      threshold,
      day,
      riskLevel,
      label,
      probRangeText,
      validStart: typeof attrs.start_time === "string" ? attrs.start_time : null,
      validEnd: typeof attrs.end_time === "string" ? attrs.end_time : null,
      geometry: f.geometry,
    });
  }
  return out;
}

function toWsoBands(collection: NoaaGeoJsonCollection): WpcWsoFeature[] {
  const out: WpcWsoFeature[] = [];
  for (const f of collection.features) {
    if (!f.geometry || (f.geometry.type !== "Polygon" && f.geometry.type !== "MultiPolygon")) {
      continue;
    }
    const attrs = f.properties ?? {};
    const outlook = typeof attrs.outlook === "string" ? attrs.outlook : "";
    const match = /(\d+)\s*%/.exec(outlook);
    const probPct = match ? Number(match[1]) : 10;
    out.push({
      probPct: Number.isFinite(probPct) ? probPct : 10,
      label: outlook || `${probPct}% Warning Criteria`,
      validTime: typeof attrs.valid_time === "string" ? attrs.valid_time : null,
      geometry: f.geometry,
    });
  }
  return out;
}

function pickActivePwpfDay(
  dayBands: readonly WpcProbBandFeature[],
  lat: number,
  lon: number
): WpcStormDay | null {
  let bestPointDay: WpcStormDay | null = null;
  let bestPointRisk = 0;
  let bestRegionDay: WpcStormDay | null = null;
  let bestRegionRisk = 0;

  for (const band of dayBands) {
    if (band.riskLevel > bestRegionRisk) {
      bestRegionRisk = band.riskLevel;
      bestRegionDay = band.day;
    }
    if (pointInWinterGeometry(lon, lat, band.geometry) && band.riskLevel > bestPointRisk) {
      bestPointRisk = band.riskLevel;
      bestPointDay = band.day;
    }
  }
  return bestPointDay ?? bestRegionDay;
}

function computePointOdds(
  lat: number,
  lon: number,
  pwpfBands: readonly WpcProbBandFeature[],
  wsoBands: readonly WpcWsoFeature[],
  chartPrecip: readonly WpcChartPrecipFeature[],
  activeDay: WpcStormDay | null
): WpcPointOdds {
  const bestForThreshold = (threshold: WpcProbBandFeature["threshold"]): string | null => {
    let best: WpcProbBandFeature | null = null;
    for (const band of pwpfBands) {
      if (band.threshold !== threshold) continue;
      if (activeDay !== null && band.day !== activeDay) continue;
      if (!pointInWinterGeometry(lon, lat, band.geometry)) continue;
      if (!best || band.riskLevel > best.riskLevel) best = band;
    }
    return best ? best.probRangeText : null;
  };

  let wsoPct: number | null = null;
  for (const band of wsoBands) {
    if (!pointInWinterGeometry(lon, lat, band.geometry)) continue;
    if (wsoPct === null || band.probPct > wsoPct) wsoPct = band.probPct;
  }

  let precipTypeAtPoint: WinterPrecipZoneKind | null = null;
  let bestPrecipRank = 0;
  for (const zone of chartPrecip) {
    if (!pointInWinterGeometry(lon, lat, zone.geometry)) continue;
    const rank = PRECIP_PRIORITY[zone.kind];
    if (rank > bestPrecipRank) {
      bestPrecipRank = rank;
      precipTypeAtPoint = zone.kind;
    }
  }

  return {
    snow4PctRange: bestForThreshold("snow4"),
    snow8PctRange: bestForThreshold("snow8"),
    snow12PctRange: bestForThreshold("snow12"),
    ice025PctRange: bestForThreshold("ice025"),
    wsoPct,
    activeDay,
    precipTypeAtPoint,
  };
}

function errMsg(reason: unknown): string {
  return reason instanceof Error ? reason.message : "unavailable";
}

function buildPhase2PwpfQueries(activePwpfDay: WpcStormDay | null) {
  return activePwpfDay !== null
    ? ([
        ["snow8", activePwpfDay, PWPF_DAY_LAYERS[activePwpfDay].snow8],
        ["snow12", activePwpfDay, PWPF_DAY_LAYERS[activePwpfDay].snow12],
        ["ice025", activePwpfDay, PWPF_DAY_LAYERS[activePwpfDay].ice025],
      ] as const)
    : ([
        ["ice025", 1, PWPF_DAY_LAYERS[1].ice025],
        ["ice025", 2, PWPF_DAY_LAYERS[2].ice025],
        ["ice025", 3, PWPF_DAY_LAYERS[3].ice025],
      ] as const);
}

export async function fetchWpcWinterMap(
  lat: number,
  lon: number,
  timezone: string,
  nowMs = Date.now(),
  options?: { readonly includeRegionalGrid?: boolean }
): Promise<WinterMapApiResponse> {
  const fetchedAt = new Date(nowMs).toISOString();
  const bbox = buildBboxParam(lat, lon);
  const degradedSources: string[] = [];

  const pwpfFields = "dn,outlook,start_time,end_time";
  const [d1s4, d2s4, d3s4, wsoRes] = await Promise.allSettled([
    queryNoaaGeoJson("wpc:pwpf-d1-4", PWPF_BASE, PWPF_DAY_LAYERS[1].snow4, bbox, pwpfFields),
    queryNoaaGeoJson("wpc:pwpf-d2-4", PWPF_BASE, PWPF_DAY_LAYERS[2].snow4, bbox, pwpfFields),
    queryNoaaGeoJson("wpc:pwpf-d3-4", PWPF_BASE, PWPF_DAY_LAYERS[3].snow4, bbox, pwpfFields),
    queryNoaaGeoJson("wpc:wso-d1-4", WSO_BASE, 5, bbox, "outlook,valid_time"),
  ]);

  const pwpfBands: WpcProbBandFeature[] = [];
  const dayResults = [
    [1, d1s4],
    [2, d2s4],
    [3, d3s4],
  ] as const;
  let pwpfFailed = false;
  for (const [day, res] of dayResults) {
    if (res.status === "fulfilled") pwpfBands.push(...toPwpfBands(res.value, "snow4", day));
    else pwpfFailed = true;
  }
  if (pwpfFailed) degradedSources.push("WPC Snowfall Probabilities (partial)");

  const wsoBands = wsoRes.status === "fulfilled" ? toWsoBands(wsoRes.value) : [];
  if (wsoRes.status === "rejected") {
    degradedSources.push(`WPC Winter Storm Outlook (${errMsg(wsoRes.reason)})`);
  }

  let activePwpfDay = pickActivePwpfDay(pwpfBands, lat, lon);
  const shouldFetchGrid =
    options?.includeRegionalGrid ?? (pwpfBands.length > 0 || wsoBands.length > 0);
  const activeChartDay: WpcStormDay = activePwpfDay ?? (wsoBands.length > 0 ? 3 : 1);
  const pwpfExtraQueries = buildPhase2PwpfQueries(activePwpfDay);

  const [extraPwpfRes, chartRes, gridRes] = await Promise.allSettled([
    Promise.allSettled(
      pwpfExtraQueries.map(([th, day, lid]) =>
        queryNoaaGeoJson(`wpc:pwpf-d${day}-${th}`, PWPF_BASE, lid, bbox, pwpfFields)
      )
    ),
    fetchWpcForecastChart(bbox, activeChartDay),
    shouldFetchGrid ? fetchRegionalSnowGrid(lat, lon, timezone) : Promise.resolve(null),
  ]);

  const regionalGrid: readonly RegionalSnowPoint[] =
    gridRes.status === "fulfilled" && gridRes.value ? gridRes.value.points : [];
  if (gridRes.status === "rejected") {
    degradedSources.push(`Regional Snowfall Grid (${errMsg(gridRes.reason)})`);
  }

  let extraPwpfFailed = extraPwpfRes.status === "rejected";
  if (extraPwpfRes.status === "fulfilled") {
    extraPwpfRes.value.forEach((res, idx) => {
      const spec = pwpfExtraQueries[idx]!;
      if (res.status === "fulfilled") pwpfBands.push(...toPwpfBands(res.value, spec[0], spec[1]));
      else extraPwpfFailed = true;
    });
    activePwpfDay ??= pickActivePwpfDay(pwpfBands, lat, lon);
  }
  if (extraPwpfFailed && !pwpfFailed) {
    degradedSources.push("WPC Snowfall Probabilities (partial)");
  }

  const chart =
    chartRes.status === "fulfilled"
      ? chartRes.value
      : { centers: [], fronts: [], precip: [], partialFailure: true };
  if (chart.partialFailure) degradedSources.push("WPC National Forecast Chart (partial)");

  const pointOdds = computePointOdds(lat, lon, pwpfBands, wsoBands, chart.precip, activePwpfDay);

  return {
    fetchedAt,
    activePwpfDay,
    activeChartDay,
    pwpfBands,
    wsoBands,
    chartPrecip: chart.precip,
    chartFronts: chart.fronts,
    chartCenters: chart.centers,
    regionalGrid,
    pointOdds,
    degradedSources,
  };
}
