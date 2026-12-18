import {
  type LocationConfig,
  type MetroStation,
  MINNEAPOLIS_LOCATION,
} from "@/lib/config/locations";
import { resolveNwsLocation } from "@/providers/nws/points";
import { auditSnapshotIntegrity, buildMeteorologicalSnapshot } from "@/services/domain/ai-context";
import { type WaitUntilFn, withJsonRouteCache } from "./server-cache";
import {
  loadCachedAfd,
  loadCachedClimate,
  loadCachedConvective,
  loadCachedEnsemble,
  loadCachedModels,
  loadCachedObservations,
} from "./weather-loaders";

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

async function resolveCanonicalLocation(input: ServerSnapshotInput): Promise<LocationConfig> {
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

  const [obsRes, ensRes, modRes, afdRes, convRes, climRes] = await Promise.allSettled([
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
