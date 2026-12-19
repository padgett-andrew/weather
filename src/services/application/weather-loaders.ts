import type { LocationConfig, MetroStation } from "@/lib/config/locations";
import type {
  AfdApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";
import type { ActiveAlert, StationObservation } from "@/lib/types/weather";
import { fetchDailyClimateForLocation, getLocalDateForTimezone } from "@/providers/acis/client";
import {
  fetchIemConvectiveContext,
  fetchNationwideLsrGeoJson,
  fetchSpcDay1GeoJson,
  type NationwideConvectiveFeeds,
} from "@/providers/iem/client";
import { fetchActiveAlerts, fetchLatestAfd, fetchMetroObservations } from "@/providers/nws/client";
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
import { type GetOrFetchResult, type WaitUntilFn, withJsonRouteCache } from "./server-cache";

export interface WeatherCoordsTarget {
  readonly lat: number;
  readonly lon: number;
  readonly timezone: string;
}

/**
 * Returns `no-store` whenever a response contains degraded partial-failure
 * sources so edge CDNs and browsers never cache incomplete data for hours.
 */
export function weatherCacheControl(
  degradedSources: readonly string[],
  healthyCacheControl: string
): string {
  return degradedSources.length > 0 ? "no-store" : healthyCacheControl;
}

async function fetchObservationsPayload(
  lat: number,
  lon: number,
  stations: readonly MetroStation[],
  primaryStationId: string
): Promise<ObservationsApiResponse> {
  const fetchedAt = new Date().toISOString();
  const degradedSources: string[] = [];
  let observations: StationObservation[] = [];
  let alerts: ActiveAlert[] = [];

  if (stations.length === 0) {
    degradedSources.push("NWS Observation Stations (unavailable)");
    try {
      alerts = await fetchActiveAlerts(lat, lon);
    } catch (err) {
      degradedSources.push(
        `NWS Active Alerts (${err instanceof Error ? err.message : "unavailable"})`
      );
    }
  } else {
    const [obsRes, alertsRes] = await Promise.allSettled([
      fetchMetroObservations(stations),
      fetchActiveAlerts(lat, lon),
    ]);
    if (obsRes.status === "fulfilled") {
      observations = obsRes.value.observations;
      degradedSources.push(...obsRes.value.degradedSources);
    } else {
      degradedSources.push("NWS Metro Observations (unavailable)");
    }
    if (alertsRes.status === "fulfilled") {
      alerts = alertsRes.value;
    } else {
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
  waitUntil?: WaitUntilFn
): Promise<GetOrFetchResult<ObservationsApiResponse>> {
  const primaryStationId = loc.stations[0]?.id ?? "";
  const stationKey = loc.stations.length > 0 ? loc.stations.map((s) => s.id).join(",") : "none";
  const cacheKey = `obs:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${customStations ? "custom" : "default"}:${stationKey}`;

  return withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 180_000,
      swrMs: 300_000,
      shouldCache: (v) => v.degradedSources.length === 0,
      waitUntil,
    },
    () => fetchObservationsPayload(loc.lat, loc.lon, loc.stations, primaryStationId)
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
      shouldCache: (v) => v.degradedSources.length === 0,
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
      shouldCache: (v) => v.degradedSources.length === 0,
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
      shouldCache: (v) => v.degradedSources.length === 0,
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

export async function loadCachedAfd(
  office: string,
  waitUntil?: WaitUntilFn
): Promise<GetOrFetchResult<AfdApiResponse>> {
  try {
    return await withJsonRouteCache(
      `afd:${office}`,
      {
        ttlMs: 900_000,
        swrMs: 1_800_000,
        shouldCache: (v) => v.afd !== null && v.degradedSources.length === 0,
        waitUntil,
      },
      async () => ({
        afd: await fetchLatestAfd(office),
        degradedSources: [] as string[],
        fetchedAt: new Date().toISOString(),
      })
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "AFD unavailable";
    return {
      value: {
        afd: null,
        degradedSources: [`NWS ${office} AFD (${msg})`],
        fetchedAt: new Date().toISOString(),
      },
      cacheStatus: "BYPASS",
    };
  }
}

function createCachedNationwideFeeds(waitUntil?: WaitUntilFn): NationwideConvectiveFeeds {
  return {
    getSpcDay1GeoJson: async () => {
      const { value } = await withJsonRouteCache(
        "convective:global:spc-day1-geojson",
        { ttlMs: 300_000, swrMs: 600_000, waitUntil },
        () => fetchSpcDay1GeoJson()
      );
      return value;
    },
    getNationwideLsrGeoJson: async () => {
      const { value } = await withJsonRouteCache(
        "convective:global:lsr-24h",
        { ttlMs: 300_000, swrMs: 600_000, waitUntil },
        () => fetchNationwideLsrGeoJson()
      );
      return value;
    },
  };
}

export function loadCachedConvective(
  loc: Pick<LocationConfig, "lat" | "lon">,
  waitUntil?: WaitUntilFn
): Promise<GetOrFetchResult<ConvectiveApiResponse>> {
  const cacheKey = `convective:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}`;
  const nationwideFeeds = createCachedNationwideFeeds(waitUntil);
  return withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 300_000,
      swrMs: 600_000,
      shouldCache: (v) => v.degradedSources.length === 0,
      waitUntil,
    },
    async () => ({
      lat: loc.lat,
      lon: loc.lon,
      ...(await fetchIemConvectiveContext(loc.lat, loc.lon, nationwideFeeds)),
    })
  );
}

export async function loadCachedClimate(
  loc: WeatherCoordsTarget & { readonly stationId?: string },
  waitUntil?: WaitUntilFn
): Promise<GetOrFetchResult<ClimateApiResponse> | null> {
  let localIsoDate: string;
  try {
    localIsoDate = getLocalDateForTimezone(loc.timezone).isoDate;
  } catch {
    return null;
  }
  const cacheKey = `climate:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${loc.timezone}:${localIsoDate}:${loc.stationId ?? "auto"}`;
  return withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 21_600_000,
      swrMs: 43_200_000,
      shouldCache: (v) => v.degradedSources.length === 0,
      waitUntil,
    },
    () =>
      fetchDailyClimateForLocation({
        lat: loc.lat,
        lon: loc.lon,
        timezone: loc.timezone,
        stationId: loc.stationId,
      })
  );
}
