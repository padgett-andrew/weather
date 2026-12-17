import type { LocationConfig } from "@/lib/config/locations";
import type {
  AfdApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";

export interface DashboardLoadTargets {
  readonly setObservations: (value: ObservationsApiResponse | null) => void;
  readonly setForecast: (value: ForecastApiResponse | null) => void;
  readonly setEnsemble: (value: EnsembleApiResponse | null) => void;
  readonly setModels: (value: ModelsApiResponse | null) => void;
  readonly setAfd: (value: AfdApiResponse | null) => void;
  readonly setConvective: (value: ConvectiveApiResponse | null) => void;
  readonly setClimate: (value: ClimateApiResponse | null) => void;
  readonly setClientErrors: (value: string[]) => void;
  readonly setFailedAreas: (value: string[]) => void;
  readonly setLoading: (value: boolean) => void;
}

export interface DashboardEndpointUrls {
  readonly observations: string;
  readonly forecast: string;
  readonly ensemble: string;
  readonly models: string;
  readonly afd: string;
  readonly convective: string;
  readonly climate: string;
}

export type DashboardFetcher = <T>(url: string, signal?: AbortSignal) => Promise<T>;

export async function fetchDashboardEndpoint<T>(
  url: string,
  signal?: AbortSignal
): Promise<T> {
  const res = await fetch(url, signal ? { signal } : undefined);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export function buildDashboardUrls(loc: LocationConfig): DashboardEndpointUrls {
  const coordParams = new URLSearchParams({
    lat: String(loc.lat),
    lon: String(loc.lon),
    tz: loc.timezone,
  });
  const obsParams = new URLSearchParams(coordParams);
  if (loc.stations.length > 0) {
    obsParams.set("stations", loc.stations.map((s) => s.id).join(","));
  }
  const climParams = new URLSearchParams(coordParams);
  if (loc.stations[0]?.id) {
    climParams.set("station", loc.stations[0].id);
  }

  return {
    observations: `/api/weather/observations?${obsParams.toString()}`,
    forecast: `/api/weather/forecast?${coordParams.toString()}`,
    ensemble: `/api/weather/ensemble?${coordParams.toString()}`,
    models: `/api/weather/models?${coordParams.toString()}`,
    afd: `/api/weather/afd?office=${encodeURIComponent(loc.nwsOffice)}`,
    convective: `/api/weather/convective?${coordParams.toString()}`,
    climate: `/api/weather/climate?${climParams.toString()}`,
  };
}

/**
 * Coordinates location-scoped dashboard fetches with a monotonic sequence guard
 * and upfront state clearing so partial failures or out-of-order settlements
 * never leak data from a previously selected city.
 */
export function createDashboardLoader(
  targets: DashboardLoadTargets,
  fetcher: DashboardFetcher = fetchDashboardEndpoint
) {
  let loadSeq = 0;
  let activeController: AbortController | null = null;

  async function loadAll(loc: LocationConfig): Promise<boolean> {
    const seq = ++loadSeq;
    activeController?.abort();
    const controller = new AbortController();
    activeController = controller;

    targets.setLoading(true);
    targets.setObservations(null);
    targets.setForecast(null);
    targets.setEnsemble(null);
    targets.setModels(null);
    targets.setAfd(null);
    targets.setConvective(null);
    targets.setClimate(null);
    targets.setClientErrors([]);
    targets.setFailedAreas([]);

    const urls = buildDashboardUrls(loc);
    const [obsRes, fcRes, ensRes, modRes, afdRes, convRes, climRes] =
      await Promise.allSettled([
        fetcher<ObservationsApiResponse>(urls.observations, controller.signal),
        fetcher<ForecastApiResponse>(urls.forecast, controller.signal),
        fetcher<EnsembleApiResponse>(urls.ensemble, controller.signal),
        fetcher<ModelsApiResponse>(urls.models, controller.signal),
        fetcher<AfdApiResponse>(urls.afd, controller.signal),
        fetcher<ConvectiveApiResponse>(urls.convective, controller.signal),
        fetcher<ClimateApiResponse>(urls.climate, controller.signal),
      ]);

    if (seq !== loadSeq) return false;
    activeController = null;

    const errors: string[] = [];
    const failed = new Set<string>();

    function applyResult<T>(
      res: PromiseSettledResult<T>,
      setter: (val: T | null) => void,
      errLabel: string,
      area: string
    ) {
      if (res.status === "fulfilled") {
        setter(res.value);
      } else {
        errors.push(errLabel);
        failed.add(area);
      }
    }

    applyResult(obsRes, targets.setObservations, "Observations API failed", "Observations");
    applyResult(fcRes, targets.setForecast, "10-Day Forecast API failed", "Forecast");
    applyResult(ensRes, targets.setEnsemble, "Ensemble API failed", "Models");
    applyResult(modRes, targets.setModels, "Models API failed", "Models");
    applyResult(afdRes, targets.setAfd, "AFD API failed", "Discussion");
    applyResult(convRes, targets.setConvective, "Convective API failed", "Radar");
    applyResult(climRes, targets.setClimate, "Climate API failed", "Almanac");

    targets.setClientErrors(errors);
    targets.setFailedAreas([...failed]);
    targets.setLoading(false);
    return true;
  }

  return { loadAll };
}
