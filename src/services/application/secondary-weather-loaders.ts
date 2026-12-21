import type { LocationConfig } from "@/lib/config/locations";
import type {
  AfdApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  WinterMapApiResponse,
} from "@/lib/types/dashboard";
import { fetchDailyClimateForLocation, getLocalDateForTimezone } from "@/providers/acis/client";
import {
  fetchIemConvectiveContext,
  fetchNationwideLsrGeoJson,
  fetchSpcDay1GeoJson,
  type NationwideConvectiveFeeds,
} from "@/providers/iem/client";
import { fetchLatestAfd } from "@/providers/nws/client";
import { fetchWpcWinterMap } from "@/providers/wpc/client";
import { type GetOrFetchResult, type WaitUntilFn, withJsonRouteCache } from "./server-cache";
import { degradedAwareTtl, type WeatherCoordsTarget } from "./weather-loaders";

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
        resolveTtl: (v) =>
          v.afd !== null && v.degradedSources.length === 0
            ? { ttlMs: 900_000, swrMs: 1_800_000 }
            : null,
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
        "convective:global:spc-day1-geojson:v2",
        { ttlMs: 300_000, swrMs: 600_000, waitUntil },
        () => fetchSpcDay1GeoJson()
      );
      return value;
    },
    getNationwideLsrGeoJson: async () => {
      const { value } = await withJsonRouteCache(
        "convective:global:lsr-24h:v2",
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
  const cacheKey = `convective:v2:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}`;
  const nationwideFeeds = createCachedNationwideFeeds(waitUntil);
  return withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 300_000,
      swrMs: 600_000,
      resolveTtl: (v) =>
        degradedAwareTtl(
          v.degradedSources,
          { ttlMs: 300_000, swrMs: 600_000 },
          v.nexradFrames.length > 0
        ),
      waitUntil,
    },
    async () => ({
      lat: loc.lat,
      lon: loc.lon,
      ...(await fetchIemConvectiveContext(loc.lat, loc.lon, nationwideFeeds)),
    })
  );
}

export function loadCachedWinterMap(
  loc: WeatherCoordsTarget,
  waitUntil?: WaitUntilFn
): Promise<GetOrFetchResult<WinterMapApiResponse>> {
  const cacheKey = `winter-map:v1:${loc.lat.toFixed(2)},${loc.lon.toFixed(2)}:${loc.timezone}`;
  return withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 1_800_000,
      swrMs: 3_600_000,
      resolveTtl: (v) =>
        degradedAwareTtl(
          v.degradedSources,
          { ttlMs: 1_800_000, swrMs: 3_600_000 },
          v.pwpfBands.length > 0 ||
            v.wsoBands.length > 0 ||
            v.chartPrecip.length > 0 ||
            v.regionalGrid.length > 0
        ),
      waitUntil,
    },
    () => fetchWpcWinterMap(loc.lat, loc.lon, loc.timezone)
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
      resolveTtl: (v) =>
        degradedAwareTtl(
          v.degradedSources,
          { ttlMs: 21_600_000, swrMs: 43_200_000 },
          v.climate.normalHighF !== null || v.climate.recordHighF !== null
        ),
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
