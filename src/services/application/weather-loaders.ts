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

async function fetchObservationsPayload(
  lat: number,
  lon: number,
  stations: readonly MetroStation[],
  primaryStationId: string,
  includeAlerts: boolean,
  waitUntil?: WaitUntilFn
): Promise<ObservationsApiResponse> {
  const fetchedAt = new Date().toISOString();
  const degradedSources: string[] = [];
  let observations: StationObservation[] = [];
  let alerts: ActiveAlert[] = [];

  const alertsPromise = includeAlerts ? loadCachedAlerts({ lat, lon }, waitUntil) : null;

  if (stations.length === 0) {
    degradedSources.push("NWS Observation Stations (unavailable)");
    if (alertsPromise) {
      const { value: alertData } = await alertsPromise;
      alerts = [...alertData.alerts];
      degradedSources.push(...alertData.degradedSources);
    }
  } else {
    const [obsRes, alertsRes] = await Promise.allSettled([
      fetchMetroObservations(stations),
      alertsPromise ?? Promise.resolve(null),
    ]);
    if (obsRes.status === "fulfilled") {
      observations = obsRes.value.observations;
      degradedSources.push(...obsRes.value.degradedSources);
    } else {
      degradedSources.push("NWS Metro Observations (unavailable)");
    }
    if (alertsRes.status === "fulfilled" && alertsRes.value) {
      alerts = [...alertsRes.value.value.alerts];
      degradedSources.push(...alertsRes.value.value.degradedSources);
    } else if (alertsRes.status === "rejected") {
      degradedSources.push(
        `NWS Active Alerts (${alertsRes.reason instanceof Error ? alertsRes.reason.message : "unavailable"})`
      );
    }
  }

  return {
    location: `${lat.toFixed(4)},${lon.toFixed(4)}`,
    observations,
    spread: summarizeMetroSpread(observations, primaryStationId),
    alerts,
    degradedSources,
    fetchedAt,
  };
}

export function loadCachedObservations(
  loc: Pick<LocationConfig, "lat" | "lon" | "stations">,
  customStations: boolean,
  waitUntil?: WaitUntilFn,
  includeAlerts = true
): Promise<GetOrFetchResult<ObservationsApiResponse>> {
  const primaryStationId = loc.stations[0]?.id ?? "";
  const stationKey = loc.stations.length > 0 ? loc.stations.map((s) => s.id).join(",") : "none";
  const cacheKey = `obs:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${customStations ? "custom" : "default"}:${includeAlerts ? "alerts" : "no-alerts"}:${stationKey}`;

  return withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 180_000,
      swrMs: 300_000,
      resolveTtl: (v) =>
        degradedAwareTtl(
          v.degradedSources,
          { ttlMs: 180_000, swrMs: 300_000 },
          v.spread.reportingStations > 0 || v.alerts.length > 0
        ),
      waitUntil,
    },
    () =>
      fetchObservationsPayload(
        loc.lat,
        loc.lon,
        loc.stations,
        primaryStationId,
        includeAlerts,
        waitUntil
      )
  );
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
  const [omRes, nwsSnowRes] = await Promise.allSettled([
    fetchOpenMeteoForecast(loc.lat, loc.lon, loc.timezone, days),
    nwsGrid
      ? fetchNwsGridpointSnow(nwsGrid.office, nwsGrid.gridX, nwsGrid.gridY, loc.timezone)
      : Promise.resolve(null),
  ]);
  const nwsSnow = nwsSnowRes.status === "fulfilled" ? nwsSnowRes.value : null;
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
  const cacheKey = `forecast:v2:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${loc.timezone}:${days}:${gridKey}`;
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
