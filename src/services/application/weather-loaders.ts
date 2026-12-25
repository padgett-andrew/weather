import {
  isNearMinneapolis,
  type LocationConfig,
  type MetroStation,
  MINNEAPOLIS_LOCATION,
} from "@/lib/config/locations";
import type {
  AlertsApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";
import type { ActiveAlert, StationObservation } from "@/lib/types/weather";
import { fetchActiveAlerts, fetchMetroObservations } from "@/providers/nws/client";
import { fetchNwsFallbackForecast } from "@/providers/nws/forecast";
import { fetchNwsGridpointSnow } from "@/providers/nws/gridpoints";
import { fetchOpenMeteoAirQuality } from "@/providers/open-meteo/air-quality";
import { fetchOpenMeteoEnsembles } from "@/providers/open-meteo/ensemble";
import { fetchOpenMeteoForecast } from "@/providers/open-meteo/forecast";
import { fetchOpenMeteoModels } from "@/providers/open-meteo/models";
import {
  computeHourlyEnsemble,
  sliceEnsembleMembers,
  summarizeEnsembleWindow,
} from "@/services/domain/ensemble-stats";
import { summarizeMetroSpread } from "@/services/domain/metro-spread";
import { findCurrentHourIndex } from "@/services/domain/time-window";
import { analyzeWinterReality } from "@/services/domain/winter-metrics";
import {
  type CacheTtlSpec,
  type GetOrFetchResult,
  isTestEnvironment,
  type WaitUntilFn,
  withJsonRouteCache,
} from "./server-cache";

export interface WeatherCoordsTarget {
  readonly lat: number;
  readonly lon: number;
  readonly timezone: string;
  readonly nwsOffice?: string;
  readonly nwsGridX?: number;
  readonly nwsGridY?: number;
}

const DEGRADED_TTL_SPEC: CacheTtlSpec = { ttlMs: 45_000, swrMs: 60_000 };
export const DEGRADED_CACHE_CONTROL = "public, max-age=45, s-maxage=45, stale-while-revalidate=60";

/**
 * Returns a short 45s TTL for partial degradations (preventing cache-bypass storms
 * when a single secondary station or model flakes), or `no-store` only on total outage.
 */
export function weatherCacheControl(
  degradedSources: readonly string[],
  healthyCacheControl: string,
  hasUsableData = true
): string {
  if (degradedSources.length === 0) return healthyCacheControl;
  return hasUsableData ? DEGRADED_CACHE_CONTROL : "no-store";
}

export function degradedAwareTtl(
  degradedSources: readonly string[],
  healthy: CacheTtlSpec,
  hasUsableData: boolean
): CacheTtlSpec | null {
  if (degradedSources.length === 0) return healthy;
  return hasUsableData ? DEGRADED_TTL_SPEC : null;
}

export function loadCachedAlerts(
  loc: Pick<LocationConfig, "lat" | "lon">,
  waitUntil?: WaitUntilFn
): Promise<GetOrFetchResult<AlertsApiResponse>> {
  const cacheKey = `alerts:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}`;
  return withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 45_000,
      swrMs: 60_000,
      resolveTtl: (v) => (v.degradedSources.length === 0 ? { ttlMs: 45_000, swrMs: 60_000 } : null),
      waitUntil,
    },
    async () => {
      const fetchedAt = new Date().toISOString();
      try {
        const alerts = await fetchActiveAlerts(loc.lat, loc.lon);
        return {
          location: `${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}`,
          alerts,
          degradedSources: [],
          fetchedAt,
        };
      } catch (err) {
        return {
          location: `${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}`,
          alerts: [],
          degradedSources: [
            `NWS Active Alerts (${err instanceof Error ? err.message : "unavailable"})`,
          ],
          fetchedAt,
        };
      }
    }
  );
}

interface CachedStationObservations {
  readonly observations: readonly StationObservation[];
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

function applyStationDisplayMetadata(
  observations: readonly StationObservation[],
  stations: readonly MetroStation[]
): StationObservation[] {
  const metaById = new Map(stations.map((s) => [s.id, s]));
  return observations.map((obs) => {
    const meta = metaById.get(obs.stationId);
    if (!meta) return obs;
    return {
      ...obs,
      stationName: meta.name,
      role: meta.role,
    };
  });
}

function loadCachedStationObservations(
  lat: number,
  lon: number,
  stations: readonly MetroStation[],
  waitUntil?: WaitUntilFn
): Promise<GetOrFetchResult<CachedStationObservations>> {
  const stationKey = stations.length > 0 ? stations.map((s) => s.id).join(",") : "none";
  // Cache strictly by coords + station IDs so dashboard & AI snapshot share 100% cache hits
  const cacheKey = `obs:stations:v2:${lat.toFixed(4)},${lon.toFixed(4)}:${stationKey}`;

  return withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 180_000,
      swrMs: 300_000,
      resolveTtl: (v) =>
        degradedAwareTtl(
          v.degradedSources,
          { ttlMs: 180_000, swrMs: 300_000 },
          v.observations.some((o) => o.status === "ok")
        ),
      waitUntil,
    },
    async () => {
      const fetchedAt = new Date().toISOString();
      if (stations.length === 0) {
        return {
          observations: [],
          degradedSources: ["NWS Observation Stations (unavailable)"],
          fetchedAt,
        };
      }
      try {
        const res = await fetchMetroObservations(stations);
        return { observations: res.observations, degradedSources: res.degradedSources, fetchedAt };
      } catch {
        return {
          observations: [],
          degradedSources: ["NWS Metro Observations (unavailable)"],
          fetchedAt,
        };
      }
    }
  );
}

export async function loadCachedObservations(
  loc: Pick<LocationConfig, "lat" | "lon" | "stations">,
  waitUntil?: WaitUntilFn,
  includeAlerts = true
): Promise<GetOrFetchResult<ObservationsApiResponse>> {
  const primaryStationId = loc.stations[0]?.id ?? "";
  const [obsResult, alertsResult] = await Promise.all([
    loadCachedStationObservations(loc.lat, loc.lon, loc.stations, waitUntil),
    includeAlerts
      ? loadCachedAlerts({ lat: loc.lat, lon: loc.lon }, waitUntil)
      : Promise.resolve(null),
  ]);

  const observations = applyStationDisplayMetadata(obsResult.value.observations, loc.stations);
  const alerts: ActiveAlert[] = alertsResult ? [...alertsResult.value.alerts] : [];
  const degradedSources = [
    ...obsResult.value.degradedSources,
    ...(alertsResult ? alertsResult.value.degradedSources : []),
  ];

  return {
    value: {
      location: `${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}`,
      observations,
      spread: summarizeMetroSpread(observations, primaryStationId),
      alerts,
      degradedSources,
      fetchedAt: obsResult.value.fetchedAt,
    },
    cacheStatus: obsResult.cacheStatus,
  };
}

function resolveForecastNwsGrid(
  loc: WeatherCoordsTarget
): { office: string; gridX: number; gridY: number } | null {
  if (
    loc.nwsOffice &&
    loc.nwsGridX !== undefined &&
    loc.nwsGridY !== undefined &&
    (loc.nwsGridX > 0 || loc.nwsGridY > 0)
  ) {
    return { office: loc.nwsOffice, gridX: loc.nwsGridX, gridY: loc.nwsGridY };
  }
  if (isNearMinneapolis(loc.lat, loc.lon)) {
    return {
      office: MINNEAPOLIS_LOCATION.nwsOffice,
      gridX: MINNEAPOLIS_LOCATION.nwsGridX,
      gridY: MINNEAPOLIS_LOCATION.nwsGridY,
    };
  }
  return null;
}

async function fetchForecastWithFallback(
  loc: WeatherCoordsTarget,
  days: number,
  nwsGrid: { office: string; gridX: number; gridY: number } | null,
  gridKey: string
): Promise<ForecastApiResponse> {
  const [omRes, nwsSnowRes, airQualityRes] = await Promise.allSettled([
    fetchOpenMeteoForecast(loc.lat, loc.lon, loc.timezone, days),
    nwsGrid
      ? fetchNwsGridpointSnow(nwsGrid.office, nwsGrid.gridX, nwsGrid.gridY, loc.timezone)
      : Promise.resolve(null),
    fetchOpenMeteoAirQuality(loc.lat, loc.lon, loc.timezone),
  ]);
  const nwsSnow = nwsSnowRes.status === "fulfilled" ? nwsSnowRes.value : null;
  const airQuality = airQualityRes.status === "fulfilled" ? airQualityRes.value : null;
  let data =
    omRes.status === "fulfilled"
      ? omRes.value
      : {
          sourceModel: "Open-Meteo Best Match",
          timezone: loc.timezone,
          daily: [],
          hourly: [],
          degradedSources: [
            `10-Day Forecast (${omRes.reason instanceof Error ? omRes.reason.message : "unavailable"})`,
          ],
          fetchedAt: new Date().toISOString(),
        };
  if (data.daily.length === 0) {
    const fallback = await fetchNwsFallbackForecast({
      lat: loc.lat,
      lon: loc.lon,
      timezone: loc.timezone,
      days,
      grid: nwsGrid,
      nwsSnow,
    });
    if (!isTestEnvironment()) {
      const event = fallback ? "forecast_nws_fallback" : "forecast_unavailable";
      const reason = data.degradedSources[0] ?? "empty";
      console.warn(
        JSON.stringify({
          level: "warn",
          event,
          reason,
          gridKey,
          timestamp: new Date().toISOString(),
        })
      );
    }
    if (fallback) data = fallback;
  }
  return {
    lat: loc.lat,
    lon: loc.lon,
    timezone: data.timezone,
    sourceModel: data.sourceModel,
    daily: data.daily,
    hourly: data.hourly,
    nwsSnow,
    airQuality,
    degradedSources: data.degradedSources,
    fetchedAt: data.fetchedAt,
  };
}

export function loadCachedForecast(
  loc: WeatherCoordsTarget,
  days = 10,
  waitUntil?: WaitUntilFn
): Promise<GetOrFetchResult<ForecastApiResponse>> {
  const nwsGrid = resolveForecastNwsGrid(loc);
  const gridKey = nwsGrid ? `${nwsGrid.office}:${nwsGrid.gridX},${nwsGrid.gridY}` : "no-grid";
  const cacheKey = `forecast:v3:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${loc.timezone}:${days}:${gridKey}`;
  return withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 900_000,
      swrMs: 1_800_000,
      resolveTtl: (v) => {
        if (v.degradedSources.length > 0) {
          return degradedAwareTtl(
            v.degradedSources,
            { ttlMs: 900_000, swrMs: 1_800_000 },
            v.daily.length > 0 || v.hourly.length > 0
          );
        }
        if (v.sourceModel === "NWS Forecast" || (nwsGrid && v.nwsSnow === null)) {
          return { ttlMs: 120_000, swrMs: 180_000 };
        }
        return { ttlMs: 900_000, swrMs: 1_800_000 };
      },
      waitUntil,
    },
    () => fetchForecastWithFallback(loc, days, nwsGrid, gridKey)
  );
}

export function loadCachedEnsemble(
  loc: WeatherCoordsTarget,
  waitUntil?: WaitUntilFn
): Promise<GetOrFetchResult<EnsembleApiResponse>> {
  const cacheKey = `ensemble:v2:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${loc.timezone}`;
  return withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 900_000,
      swrMs: 1_800_000,
      resolveTtl: (v) =>
        degradedAwareTtl(
          v.degradedSources,
          { ttlMs: 900_000, swrMs: 1_800_000 },
          v.totalMembers > 0
        ),
      waitUntil,
    },
    async () => {
      const raw = await fetchOpenMeteoEnsembles(loc.lat, loc.lon, loc.timezone, 5);
      const startIdx = findCurrentHourIndex(raw.times, {
        timezone: loc.timezone,
        now: new Date(),
      });
      const forwardTimes = raw.times.slice(startIdx, startIdx + 96);
      const forwardMembers = sliceEnsembleMembers(raw.members, startIdx, 96);
      return {
        lat: loc.lat,
        lon: loc.lon,
        timezone: loc.timezone,
        totalMembers: raw.members.length,
        modelCounts: raw.modelCounts,
        windows: {
          h24: summarizeEnsembleWindow(forwardMembers, 24),
          h48: summarizeEnsembleWindow(forwardMembers, 48),
          h72: summarizeEnsembleWindow(forwardMembers, 72),
          h96: summarizeEnsembleWindow(forwardMembers, 96),
        },
        hourly: computeHourlyEnsemble(forwardTimes, forwardMembers),
        degradedSources: raw.degradedSources,
        fetchedAt: raw.fetchedAt,
      };
    }
  );
}

export function loadCachedModels(
  loc: WeatherCoordsTarget,
  waitUntil?: WaitUntilFn
): Promise<GetOrFetchResult<ModelsApiResponse>> {
  const cacheKey = `models:v2:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${loc.timezone}`;
  return withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 900_000,
      swrMs: 1_800_000,
      resolveTtl: (v) =>
        degradedAwareTtl(
          v.degradedSources,
          { ttlMs: 900_000, swrMs: 1_800_000 },
          v.models.some((m) => m.status === "ok")
        ),
      waitUntil,
    },
    async () => {
      const data = await fetchOpenMeteoModels(loc.lat, loc.lon, loc.timezone, 5);
      const winter = data.primarySeries
        ? analyzeWinterReality(
            {
              times: data.primarySeries.times,
              temp2mC: data.primarySeries.temp2mC,
              temp850C: data.primarySeries.temp850C,
              freezingLevelM: data.primarySeries.freezingLevelM,
              precipMm: data.primarySeries.precipMm,
              snowfallCm: data.primarySeries.snowfallCm,
            },
            96
          )
        : null;
      return {
        lat: loc.lat,
        lon: loc.lon,
        timezone: loc.timezone,
        times: data.times,
        models: data.models,
        primarySeries: data.primarySeries,
        winter,
        degradedSources: data.degradedSources,
        fetchedAt: data.fetchedAt,
      };
    }
  );
}
