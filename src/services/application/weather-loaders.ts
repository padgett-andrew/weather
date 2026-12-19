import type { LocationConfig, MetroStation } from "@/lib/config/locations";
import type {
  AlertsApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";
import type { ActiveAlert, StationObservation } from "@/lib/types/weather";
import { fetchActiveAlerts, fetchMetroObservations } from "@/providers/nws/client";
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
  type WaitUntilFn,
  withJsonRouteCache,
} from "./server-cache";

export interface WeatherCoordsTarget {
  readonly lat: number;
  readonly lon: number;
  readonly timezone: string;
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

export function loadCachedForecast(
  loc: WeatherCoordsTarget,
  days = 10,
  waitUntil?: WaitUntilFn
): Promise<GetOrFetchResult<ForecastApiResponse>> {
  const cacheKey = `forecast:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${loc.timezone}:${days}`;
  return withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 900_000,
      swrMs: 1_800_000,
      resolveTtl: (v) =>
        degradedAwareTtl(
          v.degradedSources,
          { ttlMs: 900_000, swrMs: 1_800_000 },
          v.daily.length > 0 || v.hourly.length > 0
        ),
      waitUntil,
    },
    async () => {
      const data = await fetchOpenMeteoForecast(loc.lat, loc.lon, loc.timezone, days);
      return {
        lat: loc.lat,
        lon: loc.lon,
        timezone: data.timezone,
        sourceModel: data.sourceModel,
        daily: data.daily,
        hourly: data.hourly,
        degradedSources: data.degradedSources,
        fetchedAt: data.fetchedAt,
      };
    }
  );
}

export function loadCachedEnsemble(
  loc: WeatherCoordsTarget,
  waitUntil?: WaitUntilFn
): Promise<GetOrFetchResult<EnsembleApiResponse>> {
  const cacheKey = `ensemble:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${loc.timezone}`;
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
      const raw = await fetchOpenMeteoEnsembles(loc.lat, loc.lon, loc.timezone, 4);
      const startIdx = findCurrentHourIndex(raw.times, {
        timezone: loc.timezone,
        now: new Date(),
      });
      const forwardTimes = raw.times.slice(startIdx, startIdx + 72);
      const forwardMembers = sliceEnsembleMembers(raw.members, startIdx, 72);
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
  const cacheKey = `models:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${loc.timezone}`;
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
      const data = await fetchOpenMeteoModels(loc.lat, loc.lon, loc.timezone, 4);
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
            48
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
