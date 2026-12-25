import {
  isNearMinneapolis,
  isUsLocation,
  type LocationConfig,
  type MetroStation,
  MINNEAPOLIS_LOCATION,
} from "@/lib/config/locations";
import type {
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
  WinterMapApiResponse,
} from "@/lib/types/dashboard";
import { auditSnapshotIntegrity, buildMeteorologicalSnapshot } from "@/services/domain/ai-context";
import { shouldShowThermalProfile } from "@/services/domain/winter-metrics";
import {
  loadCachedAfd,
  loadCachedClimate,
  loadCachedConvective,
  loadCachedResolvedLocation,
  loadCachedWinterMap,
} from "./secondary-weather-loaders";
import type { WaitUntilFn } from "./server-cache";
import {
  loadCachedEnsemble,
  loadCachedForecast,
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

function buildFallbackLocation(input: ServerSnapshotInput): LocationConfig {
  const lat = Number(input.lat.toFixed(4));
  const lon = Number(input.lon.toFixed(4));
  const office = input.office ?? "";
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
    state: office ? "US" : "Intl",
    lat,
    lon,
    timezone: input.timezone ?? MINNEAPOLIS_LOCATION.timezone,
    nwsOffice: office,
    nwsGridX: 0,
    nwsGridY: 0,
    nexradSite: office ? `K${office}` : "",
    stations,
    isUs: Boolean(office),
  };
}

async function resolveCanonicalLocation(input: ServerSnapshotInput): Promise<LocationConfig> {
  if (isNearMinneapolis(input.lat, input.lon)) {
    return MINNEAPOLIS_LOCATION;
  }

  try {
    const { value } = await loadCachedResolvedLocation({
      lat: input.lat,
      lon: input.lon,
      timezone: input.timezone,
      waitUntil: input.waitUntil,
    });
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

function hasWinterSnapshotSignal(
  observations: ObservationsApiResponse | null,
  forecast: ForecastApiResponse | null,
  models: ModelsApiResponse | null
): boolean {
  const hasWinterAlert = (observations?.alerts ?? []).some((a) =>
    /winter|snow|blizzard|ice|freez|frost|sleet/i.test(a.event)
  );
  if (hasWinterAlert) return true;
  if (shouldShowThermalProfile(models?.winter ?? null)) return true;
  const days = (forecast?.daily ?? []).slice(0, 4);
  return days.some(
    (d) =>
      (d.snowfallSumIn ?? 0) >= 0.2 ||
      ((d.tempMinF ?? 99) <= 38 &&
        ((d.precipProbMaxPct ?? 0) >= 25 || (d.precipSumIn ?? 0) >= 0.05))
  );
}

function settledValue<T>(res: PromiseSettledResult<{ readonly value: T } | null>): T | null {
  return res.status === "fulfilled" ? (res.value?.value ?? null) : null;
}

function collectSnapshotDegraded(params: {
  readonly location: LocationConfig;
  readonly usLoc: boolean;
  readonly observations: ObservationsApiResponse | null;
  readonly forecast: ForecastApiResponse | null;
  readonly ensemble: { readonly degradedSources: readonly string[] } | null;
  readonly models: ModelsApiResponse | null;
  readonly afd: { readonly degradedSources: readonly string[] } | null;
  readonly convective: { readonly degradedSources: readonly string[] } | null;
  readonly climate: { readonly degradedSources: readonly string[] } | null;
}): string[] {
  const list: string[] = [];
  if (params.usLoc) {
    list.push(...(params.observations?.degradedSources ?? ["NWS Observations (unavailable)"]));
  }
  list.push(...(params.forecast?.degradedSources ?? []));
  list.push(...(params.ensemble?.degradedSources ?? ["Ensemble Guidance (unavailable)"]));
  list.push(...(params.models?.degradedSources ?? ["Multi-Model Guidance (unavailable)"]));
  if (params.usLoc) {
    list.push(
      ...(params.afd?.degradedSources ?? [`NWS ${params.location.nwsOffice} AFD (unavailable)`])
    );
    list.push(...(params.convective?.degradedSources ?? ["Convective Outlook (unavailable)"]));
  }
  list.push(...(params.climate?.degradedSources ?? []));
  return list;
}

/**
 * Assembles the live meteorological snapshot strictly server-side from cached
 * provider fetches so clients can never spoof or prompt-inject weather data.
 */
export async function assembleServerWeatherSnapshot(
  input: ServerSnapshotInput
): Promise<ServerSnapshotResult> {
  const location = await resolveCanonicalLocation(input);
  const usLoc = isUsLocation(location);

  const [obsRes, fcRes, ensRes, modRes, afdRes, convRes, climRes] = await Promise.allSettled([
    usLoc ? loadCachedObservations(location, input.waitUntil, true) : Promise.resolve(null),
    loadCachedForecast(location, 10, input.waitUntil),
    loadCachedEnsemble(location, input.waitUntil),
    loadCachedModels(location, input.waitUntil),
    usLoc ? loadCachedAfd(location.nwsOffice, input.waitUntil) : Promise.resolve(null),
    usLoc ? loadCachedConvective(location, input.waitUntil) : Promise.resolve(null),
    usLoc
      ? loadCachedClimate(
          {
            lat: location.lat,
            lon: location.lon,
            timezone: location.timezone,
            stationId: location.stations[0]?.id,
          },
          input.waitUntil
        )
      : Promise.resolve(null),
  ]);

  const observations = settledValue(obsRes);
  const forecast = settledValue(fcRes);
  const ensemble = settledValue(ensRes);
  const models = settledValue(modRes);
  const afd = settledValue(afdRes);
  const convective = settledValue(convRes);
  const climate = settledValue(climRes);

  // Only incur WPC winter-map upstream calls when winter risk actually exists in the US window
  let winterMap: WinterMapApiResponse | null = null;
  if (usLoc && hasWinterSnapshotSignal(observations, forecast, models)) {
    winterMap = await loadCachedWinterMap(location, input.waitUntil)
      .then((res) => res.value)
      .catch(() => null);
  }

  const degradedSources = collectSnapshotDegraded({
    location,
    usLoc,
    observations,
    forecast,
    ensemble,
    models,
    afd,
    convective,
    climate,
  });

  const snapshotText = buildMeteorologicalSnapshot({
    location,
    observations,
    forecast,
    ensemble,
    models,
    afd,
    convective,
    climate,
    winterMap,
    degradedSources,
    now: new Date(),
  });

  const audit = auditSnapshotIntegrity(snapshotText);
  if (!audit.ok) {
    throw new Error(`Server snapshot failed integrity audit: ${audit.issues.join("; ")}`);
  }

  return { snapshotText, location, degradedSources };
}
