import {
  MINNEAPOLIS_LOCATION,
  type LocationConfig,
  type MetroStation,
} from "@/lib/config/locations";
import type {
  AfdApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  EnsembleApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";
import {
  fetchDailyClimateForLocation,
  getLocalDateForTimezone,
} from "@/providers/acis/client";
import { fetchIemConvectiveContext } from "@/providers/iem/client";
import {
  fetchActiveAlerts,
  fetchLatestAfd,
  fetchMetroObservations,
  type ActiveAlert,
} from "@/providers/nws/client";
import { resolveNwsLocation } from "@/providers/nws/points";
import { fetchOpenMeteoEnsembles } from "@/providers/open-meteo/ensemble";
import { fetchOpenMeteoModels } from "@/providers/open-meteo/models";
import {
  auditSnapshotIntegrity,
  buildMeteorologicalSnapshot,
} from "@/services/ai-context";
import {
  computeHourlyEnsemble,
  sliceEnsembleMembers,
  summarizeEnsembleWindow,
} from "@/services/ensemble-stats";
import {
  summarizeMetroSpread,
  type StationObservation,
} from "@/services/metro-spread";
import {
  withJsonRouteCache,
  type WaitUntilFn,
} from "@/services/server-cache";
import { findCurrentHourIndex } from "@/services/time-window";
import { analyzeWinterReality } from "@/services/winter-metrics";

export interface ServerSnapshotInput {
  readonly lat: number;
  readonly lon: number;
  readonly office?: string;
  readonly timezone?: string;
  readonly stations?: readonly string[];
  readonly waitUntil?: WaitUntilFn;
}

export interface ServerSnapshotResult {
  readonly snapshotText: string;
  readonly location: LocationConfig;
  readonly degradedSources: readonly string[];
}

function isNearMinneapolis(lat: number, lon: number): boolean {
  return (
    Math.abs(lat - MINNEAPOLIS_LOCATION.lat) < 0.05 &&
    Math.abs(lon - MINNEAPOLIS_LOCATION.lon) < 0.05
  );
}

function buildFallbackLocation(input: ServerSnapshotInput): LocationConfig {
  const lat = Number(input.lat.toFixed(4));
  const lon = Number(input.lon.toFixed(4));
  const office = input.office ?? MINNEAPOLIS_LOCATION.nwsOffice;
  const stations: MetroStation[] = (input.stations ?? []).map((id, idx) => ({
    id,
    name: id,
    role: idx === 0 ? "primary" : "reliever",
    lat,
    lon,
  }));

  return {
    id: `coords-${lat.toFixed(2)}-${lon.toFixed(2)}`,
    name: `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
    state: "US",
    lat,
    lon,
    timezone: input.timezone ?? MINNEAPOLIS_LOCATION.timezone,
    nwsOffice: office,
    nwsGridX: 0,
    nwsGridY: 0,
    nexradSite: `K${office}`,
    stations,
  };
}

async function resolveCanonicalLocation(
  input: ServerSnapshotInput
): Promise<LocationConfig> {
  if (isNearMinneapolis(input.lat, input.lon)) {
    return MINNEAPOLIS_LOCATION;
  }

  const cacheKey = `loc-resolve:${JSON.stringify([input.lat.toFixed(4), input.lon.toFixed(4), "", ""])}`;
  try {
    const { value } = await withJsonRouteCache(
      cacheKey,
      {
        ttlMs: 86_400_000,
        swrMs: 86_400_000,
        shouldCache: (v) => v.location.stations.length > 0,
        waitUntil: input.waitUntil,
      },
      async () => ({
        location: await resolveNwsLocation(input.lat, input.lon),
      })
    );
    const resolved = value.location;
    if (resolved.stations.length > 0 || !input.stations?.length) {
      return {
        ...resolved,
        nwsOffice: input.office ?? resolved.nwsOffice,
        timezone: input.timezone ?? resolved.timezone,
      };
    }
    const fallbackStations: MetroStation[] = input.stations.map((id, idx) => ({
      id,
      name: id,
      role: idx === 0 ? "primary" : "reliever",
      lat: resolved.lat,
      lon: resolved.lon,
    }));
    return {
      ...resolved,
      nwsOffice: input.office ?? resolved.nwsOffice,
      timezone: input.timezone ?? resolved.timezone,
      stations: fallbackStations,
    };
  } catch {
    return buildFallbackLocation(input);
  }
}

async function loadCachedObservations(
  loc: LocationConfig,
  customStations: boolean,
  waitUntil?: WaitUntilFn
): Promise<ObservationsApiResponse> {
  const primaryStationId = loc.stations[0]?.id ?? "";
  const stationKey =
    loc.stations.length > 0 ? loc.stations.map((s) => s.id).join(",") : "none";
  const cacheKey = `obs:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${customStations ? "custom" : "default"}:${stationKey}`;

  const { value } = await withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 180_000,
      swrMs: 300_000,
      shouldCache: (v) => v.degradedSources.length === 0,
      waitUntil,
    },
    async () => {
      const fetchedAt = new Date().toISOString();
      const degradedSources: string[] = [];
      let observations: StationObservation[] = [];
      let alerts: ActiveAlert[] = [];

      if (loc.stations.length === 0) {
        degradedSources.push("NWS Observation Stations (unavailable)");
        try {
          alerts = await fetchActiveAlerts(loc.lat, loc.lon);
        } catch (err) {
          degradedSources.push(
            `NWS Active Alerts (${err instanceof Error ? err.message : "unavailable"})`
          );
        }
      } else {
        const [obsRes, alertsRes] = await Promise.allSettled([
          fetchMetroObservations(loc.stations),
          fetchActiveAlerts(loc.lat, loc.lon),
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
        location: `${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}`,
        observations,
        spread: summarizeMetroSpread(observations, primaryStationId),
        alerts,
        degradedSources,
        fetchedAt,
      };
    }
  );
  return value;
}

async function loadCachedEnsemble(
  loc: LocationConfig,
  waitUntil?: WaitUntilFn
): Promise<EnsembleApiResponse> {
  const cacheKey = `ensemble:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${loc.timezone}`;
  const { value } = await withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 900_000,
      swrMs: 1_800_000,
      shouldCache: (v) => v.degradedSources.length === 0,
      waitUntil,
    },
    async () => {
      const raw = await fetchOpenMeteoEnsembles(loc.lat, loc.lon, loc.timezone, 4);
      const startIdx = findCurrentHourIndex(raw.times, { timezone: loc.timezone });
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
  return value;
}

async function loadCachedModels(
  loc: LocationConfig,
  waitUntil?: WaitUntilFn
): Promise<ModelsApiResponse> {
  const cacheKey = `models:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${loc.timezone}`;
  const { value } = await withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 900_000,
      swrMs: 1_800_000,
      shouldCache: (v) => v.degradedSources.length === 0,
      waitUntil,
    },
    async () => {
      const data = await fetchOpenMeteoModels(loc.lat, loc.lon, loc.timezone, 3);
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
  return value;
}

async function loadCachedAfd(
  office: string,
  waitUntil?: WaitUntilFn
): Promise<AfdApiResponse> {
  try {
    const { value } = await withJsonRouteCache(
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
    return value;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "AFD unavailable";
    return {
      afd: null,
      degradedSources: [`NWS ${office} AFD (${msg})`],
      fetchedAt: new Date().toISOString(),
    };
  }
}

async function loadCachedConvective(
  loc: LocationConfig,
  waitUntil?: WaitUntilFn
): Promise<ConvectiveApiResponse> {
  const cacheKey = `convective:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}`;
  const { value } = await withJsonRouteCache(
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
      ...(await fetchIemConvectiveContext(loc.lat, loc.lon)),
    })
  );
  return value;
}

async function loadCachedClimate(
  loc: LocationConfig,
  waitUntil?: WaitUntilFn
): Promise<ClimateApiResponse | null> {
  let localIsoDate: string;
  try {
    localIsoDate = getLocalDateForTimezone(loc.timezone).isoDate;
  } catch {
    return null;
  }
  const stationId = loc.stations[0]?.id;
  const cacheKey = `climate:${loc.lat.toFixed(4)},${loc.lon.toFixed(4)}:${loc.timezone}:${localIsoDate}:${stationId ?? "auto"}`;
  const { value } = await withJsonRouteCache(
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
        stationId,
      })
  );
  return value;
}

/**
 * Assembles the live meteorological snapshot strictly server-side from cached
 * provider fetches so clients can never spoof or prompt-inject weather data.
 */
export async function assembleServerWeatherSnapshot(
  input: ServerSnapshotInput
): Promise<ServerSnapshotResult> {
  const location = await resolveCanonicalLocation(input);
  const customStations =
    !isNearMinneapolis(input.lat, input.lon) && Boolean(input.stations?.length);

  const [obsRes, ensRes, modRes, afdRes, convRes, climRes] =
    await Promise.allSettled([
      loadCachedObservations(location, customStations, input.waitUntil),
      loadCachedEnsemble(location, input.waitUntil),
      loadCachedModels(location, input.waitUntil),
      loadCachedAfd(location.nwsOffice, input.waitUntil),
      loadCachedConvective(location, input.waitUntil),
      loadCachedClimate(location, input.waitUntil),
    ]);

  const observations = obsRes.status === "fulfilled" ? obsRes.value : null;
  const ensemble = ensRes.status === "fulfilled" ? ensRes.value : null;
  const models = modRes.status === "fulfilled" ? modRes.value : null;
  const afd = afdRes.status === "fulfilled" ? afdRes.value : null;
  const convective = convRes.status === "fulfilled" ? convRes.value : null;
  const climate = climRes.status === "fulfilled" ? climRes.value : null;

  const degradedSources = [
    ...(observations?.degradedSources ?? ["NWS Observations (unavailable)"]),
    ...(ensemble?.degradedSources ?? ["Ensemble Guidance (unavailable)"]),
    ...(models?.degradedSources ?? ["Multi-Model Guidance (unavailable)"]),
    ...(afd?.degradedSources ?? [`NWS ${location.nwsOffice} AFD (unavailable)`]),
    ...(convective?.degradedSources ?? ["Convective Outlook (unavailable)"]),
    ...(climate?.degradedSources ?? []),
  ];

  const snapshotText = buildMeteorologicalSnapshot({
    location,
    observations,
    ensemble,
    models,
    afd,
    convective,
    climate,
    degradedSources,
  });

  const audit = auditSnapshotIntegrity(snapshotText);
  if (!audit.ok) {
    throw new Error(`Server snapshot failed integrity audit: ${audit.issues.join("; ")}`);
  }

  return { snapshotText, location, degradedSources };
}
