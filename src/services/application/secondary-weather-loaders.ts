import {
  isNearMinneapolis,
  isUsNwsBounds,
  type LocationConfig,
  MINNEAPOLIS_LOCATION,
} from "@/lib/config/locations";
import { SHOWCASE_US_CITIES } from "@/lib/config/showcase-cities";
import type {
  AfdApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  WinterMapApiResponse,
} from "@/lib/types/dashboard";
import type { LocationPreviewItem } from "@/lib/types/weather";
import { fetchDailyClimateForLocation, getLocalDateForTimezone } from "@/providers/acis/client";
import { ProviderError } from "@/providers/http";
import {
  fetchIemConvectiveContext,
  fetchNationwideLsrGeoJson,
  fetchSpcDay1GeoJson,
  type NationwideConvectiveFeeds,
} from "@/providers/iem/client";
import { fetchLatestAfd } from "@/providers/nws/client";
import { resolveNwsLocation } from "@/providers/nws/points";
import {
  fetchBatchLocationPreviews,
  type PreviewCoordInput,
} from "@/providers/open-meteo/previews";
import { fetchWpcWinterMap } from "@/providers/wpc/client";
import { type GetOrFetchResult, type WaitUntilFn, withJsonRouteCache } from "./server-cache";
import { degradedAwareTtl, type WeatherCoordsTarget } from "./weather-loaders";

function buildGlobalLocationConfig(params: {
  readonly lat: number;
  readonly lon: number;
  readonly name?: string;
  readonly state?: string;
  readonly timezone?: string;
}): LocationConfig {
  const lat = Number(params.lat.toFixed(4));
  const lon = Number(params.lon.toFixed(4));
  const name = params.name?.trim() || `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
  const state = params.state?.trim() || "Intl";
  const slug = `${name}-${state}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return {
    id: `${slug || "loc"}-${lat.toFixed(2)}-${lon.toFixed(2)}`,
    name,
    state,
    lat,
    lon,
    timezone: params.timezone?.trim() || "UTC",
    nwsOffice: "",
    nwsGridX: 0,
    nwsGridY: 0,
    nexradSite: "",
    stations: [],
    isUs: false,
  };
}

function applyLocationDisplayOverride(
  base: LocationConfig,
  name?: string,
  state?: string,
  timezone?: string
): LocationConfig {
  const nextName = name?.trim() || base.name;
  const nextState = state?.trim() || base.state;
  const nextTz = !base.nwsOffice && timezone?.trim() ? timezone.trim() : base.timezone;
  if (nextName === base.name && nextState === base.state && nextTz === base.timezone) return base;
  const slug = `${nextName}-${nextState}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return {
    ...base,
    id: `${slug || "loc"}-${base.lat.toFixed(2)}-${base.lon.toFixed(2)}`,
    name: nextName,
    state: nextState,
    timezone: nextTz,
  };
}

/**
 * Resolves coordinates into a canonical LocationConfig cached strictly by
 * `[lat, lon]` so `/api/location/resolve` and `assembleServerWeatherSnapshot`
 * share a single cache entry regardless of display name/state overrides.
 * Gracefully falls back to Open-Meteo global mode outside NWS coverage.
 */
export async function loadCachedResolvedLocation(params: {
  readonly lat: number;
  readonly lon: number;
  readonly name?: string;
  readonly state?: string;
  readonly timezone?: string;
  readonly waitUntil?: WaitUntilFn;
}): Promise<GetOrFetchResult<{ readonly location: LocationConfig }>> {
  const { lat, lon, name, state, timezone, waitUntil } = params;
  if (isNearMinneapolis(lat, lon) && !name && !state) {
    return { value: { location: MINNEAPOLIS_LOCATION }, cacheStatus: "HIT" };
  }
  if (!isUsNwsBounds(lat, lon)) {
    return {
      value: { location: buildGlobalLocationConfig({ lat, lon, name, state, timezone }) },
      cacheStatus: "HIT",
    };
  }

  const cacheKey = `loc-resolve:v2:${lat.toFixed(4)},${lon.toFixed(4)}`;
  const res = await withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 86_400_000,
      swrMs: 86_400_000,
      shouldCache: (v) => v.location.isUs === false || v.location.stations.length > 0,
      waitUntil,
    },
    async () => {
      try {
        const location = await resolveNwsLocation(lat, lon);
        return { location: { ...location, isUs: true } };
      } catch (err) {
        // Border/non-US points inside the US bounding box (e.g. Toronto, Vancouver) return 404 from NWS
        if (err instanceof ProviderError && err.status === 404) {
          return { location: buildGlobalLocationConfig({ lat, lon, timezone }) };
        }
        throw err;
      }
    }
  );

  return {
    value: {
      location: applyLocationDisplayOverride(res.value.location, name, state, timezone),
    },
    cacheStatus: res.cacheStatus,
  };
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
  const cacheKey = `winter-map:v2:${loc.lat.toFixed(2)},${loc.lon.toFixed(2)}:${loc.timezone}`;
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

export interface ShowcaseCityEntry {
  readonly location: LocationConfig;
  readonly preview: LocationPreviewItem;
}

export function loadCachedActiveShowcase(
  waitUntil?: WaitUntilFn
): Promise<
  GetOrFetchResult<{ readonly cities: readonly ShowcaseCityEntry[]; readonly fetchedAt: string }>
> {
  return withJsonRouteCache(
    "showcase:active-us:v1",
    { ttlMs: 600_000, swrMs: 1_200_000, waitUntil },
    async () => {
      const fetchedAt = new Date().toISOString();
      const scored = await fetchBatchLocationPreviews(
        SHOWCASE_US_CITIES.map((c) => ({ id: c.id, lat: c.lat, lon: c.lon }))
      );
      const byId = new Map(SHOWCASE_US_CITIES.map((c) => [c.id, c]));
      const ranked = scored
        .sort((a, b) => b.activityScore - a.activityScore)
        .slice(0, 4)
        .flatMap((p) => {
          const location = byId.get(p.id);
          if (!location) return [];
          const { activityScore: _score, ...preview } = p;
          return [{ location, preview }];
        });
      return { cities: ranked, fetchedAt };
    }
  );
}

export function loadCachedLocationPreviews(
  targets: readonly PreviewCoordInput[],
  waitUntil?: WaitUntilFn
): Promise<GetOrFetchResult<{ readonly previews: readonly LocationPreviewItem[] }>> {
  const key = targets
    .map((t) => `${t.id}:${t.lat.toFixed(2)},${t.lon.toFixed(2)}`)
    .sort()
    .join("|");
  return withJsonRouteCache(
    `loc-previews:v1:${key}`,
    { ttlMs: 300_000, swrMs: 600_000, waitUntil },
    async () => {
      const scored = await fetchBatchLocationPreviews(targets);
      return {
        previews: scored.map(({ activityScore: _score, ...item }) => item),
      };
    }
  );
}
