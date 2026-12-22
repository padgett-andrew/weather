import type { LocationConfig } from "@/lib/config/locations";
import {
  type CachedDashboardSnapshot,
  type DashboardSnapshotPatch,
  readDashboardCache,
  writeDashboardCache,
} from "@/lib/dashboard-cache";
import type {
  AfdApiResponse,
  AlertsApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
  WeatherTab,
  WinterMapApiResponse,
} from "@/lib/types/dashboard";

export interface DashboardLoadTargets {
  readonly setAlerts?: (value: AlertsApiResponse | null) => void;
  readonly setObservations: (value: ObservationsApiResponse | null) => void;
  readonly setForecast: (value: ForecastApiResponse | null) => void;
  readonly setEnsemble: (value: EnsembleApiResponse | null) => void;
  readonly setModels: (value: ModelsApiResponse | null) => void;
  readonly setAfd: (value: AfdApiResponse | null) => void;
  readonly setConvective: (value: ConvectiveApiResponse | null) => void;
  readonly setWinterMap?: (value: WinterMapApiResponse | null) => void;
  readonly setClimate: (value: ClimateApiResponse | null) => void;
  readonly setClientErrors: (value: string[]) => void;
  readonly setFailedAreas: (value: string[]) => void;
  readonly setLoading: (value: boolean) => void;
  readonly setRefreshing?: (value: boolean) => void;
  readonly setLastUpdatedAt?: (value: number | null) => void;
}

export interface DashboardLoadOptions {
  /** Keep existing signals onscreen (e.g. manual refresh or tab visibility return). */
  readonly preserveData?: boolean;
  /** Currently active tab so its required secondary panel fetches immediately. */
  readonly activeTab?: WeatherTab;
  /** Skip idle deferral and fetch deferred endpoints immediately (useful in tests). */
  readonly eagerDeferred?: boolean;
  /** Disable localStorage SWR hydration/persistence for deterministic test runs. */
  readonly useCache?: boolean;
}

type EndpointKey =
  | "alerts"
  | "observations"
  | "forecast"
  | "ensemble"
  | "models"
  | "convective"
  | "winterMap"
  | "afd"
  | "climate";

type DashboardEndpointUrls = Record<EndpointKey, string>;
type ErrorMap = Map<EndpointKey, { errLabel: string; area: string }>;

export type DashboardFetcher = <T>(url: string, signal?: AbortSignal) => Promise<T>;

async function fetchDashboardEndpoint<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, signal ? { signal } : undefined);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

function buildDashboardUrls(loc: LocationConfig): DashboardEndpointUrls {
  const coordParams = new URLSearchParams({
    lat: String(loc.lat),
    lon: String(loc.lon),
    tz: loc.timezone,
  });
  const alertParams = new URLSearchParams({ lat: String(loc.lat), lon: String(loc.lon) });
  const obsParams = new URLSearchParams(coordParams);
  obsParams.set("includeAlerts", "0");
  if (loc.stations.length > 0) {
    obsParams.set("stations", loc.stations.map((s) => s.id).join(","));
  }
  const forecastParams = new URLSearchParams(coordParams);
  if (loc.nwsOffice && (loc.nwsGridX > 0 || loc.nwsGridY > 0)) {
    forecastParams.set("office", loc.nwsOffice);
    forecastParams.set("gridX", String(loc.nwsGridX));
    forecastParams.set("gridY", String(loc.nwsGridY));
  }
  const climParams = new URLSearchParams(coordParams);
  if (loc.stations[0]?.id) climParams.set("station", loc.stations[0].id);

  return {
    alerts: `/api/weather/alerts?${alertParams.toString()}`,
    observations: `/api/weather/observations?${obsParams.toString()}`,
    forecast: `/api/weather/forecast?${forecastParams.toString()}`,
    ensemble: `/api/weather/ensemble?${coordParams.toString()}`,
    models: `/api/weather/models?${coordParams.toString()}`,
    afd: `/api/weather/afd?office=${encodeURIComponent(loc.nwsOffice)}`,
    convective: `/api/weather/convective?${coordParams.toString()}`,
    winterMap: `/api/weather/winter-map?${coordParams.toString()}`,
    climate: `/api/weather/climate?${climParams.toString()}`,
  };
}

interface EndpointSpec {
  readonly key: EndpointKey;
  readonly errLabel: string;
  readonly area: string;
}

const IMMEDIATE_SPECS: readonly EndpointSpec[] = [
  { key: "alerts", errLabel: "Alerts API failed", area: "Alerts" },
  { key: "observations", errLabel: "Observations API failed", area: "Observations" },
  { key: "forecast", errLabel: "10-Day Forecast API failed", area: "Forecast" },
  { key: "ensemble", errLabel: "Ensemble API failed", area: "Models" },
  { key: "models", errLabel: "Models API failed", area: "Models" },
];

const DEFERRED_SPECS: readonly EndpointSpec[] = [
  { key: "convective", errLabel: "Convective API failed", area: "Radar" },
  { key: "winterMap", errLabel: "Winter map API failed", area: "Storm map" },
  { key: "afd", errLabel: "AFD API failed", area: "Discussion" },
  { key: "climate", errLabel: "Climate API failed", area: "Almanac" },
];

const TAB_DEFERRED_KEYS: Record<WeatherTab, readonly EndpointKey[]> = {
  today: [],
  radar: ["convective", "winterMap"],
  models: [],
  discussion: ["afd"],
};

function scheduleIdle(cb: () => void): () => void {
  const win = typeof window !== "undefined" ? window : null;
  const ric = (
    win as unknown as {
      requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    } | null
  )?.requestIdleCallback;
  if (typeof ric === "function" && win) {
    const id = ric(cb, { timeout: 900 });
    return () => {
      (win as unknown as { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback?.(id);
    };
  }
  const timer = setTimeout(cb, 350);
  return () => clearTimeout(timer);
}

function clearTargetSignals(targets: DashboardLoadTargets): void {
  targets.setAlerts?.(null);
  targets.setObservations(null);
  targets.setForecast(null);
  targets.setEnsemble(null);
  targets.setModels(null);
  targets.setAfd(null);
  targets.setConvective(null);
  targets.setWinterMap?.(null);
  targets.setClimate(null);
  targets.setLastUpdatedAt?.(null);
}

function hydrateTargetSignals(targets: DashboardLoadTargets, snap: CachedDashboardSnapshot): void {
  targets.setAlerts?.(snap.alerts);
  targets.setObservations(snap.observations);
  targets.setForecast(snap.forecast);
  targets.setEnsemble(snap.ensemble);
  targets.setModels(snap.models);
  targets.setAfd(snap.afd);
  targets.setConvective(snap.convective);
  targets.setWinterMap?.(snap.winterMap);
  targets.setClimate(snap.climate);
  targets.setLastUpdatedAt?.(snap.savedAt);
}

function publishErrorMap(targets: DashboardLoadTargets, errorMap: ErrorMap): void {
  const errs: string[] = [];
  const areas = new Set<string>();
  for (const entry of errorMap.values()) {
    errs.push(entry.errLabel);
    areas.add(entry.area);
  }
  targets.setClientErrors(errs);
  targets.setFailedAreas([...areas]);
}

function applyEndpointValue(
  targets: DashboardLoadTargets,
  key: EndpointKey,
  value: unknown,
  locId: string | null,
  useCache: boolean
): void {
  const setters: Record<EndpointKey, (val: unknown) => void> = {
    alerts: (v) => targets.setAlerts?.(v as AlertsApiResponse),
    observations: (v) => targets.setObservations(v as ObservationsApiResponse),
    forecast: (v) => targets.setForecast(v as ForecastApiResponse),
    ensemble: (v) => targets.setEnsemble(v as EnsembleApiResponse),
    models: (v) => targets.setModels(v as ModelsApiResponse),
    afd: (v) => targets.setAfd(v as AfdApiResponse),
    convective: (v) => targets.setConvective(v as ConvectiveApiResponse),
    winterMap: (v) => targets.setWinterMap?.(v as WinterMapApiResponse),
    climate: (v) => targets.setClimate(v as ClimateApiResponse),
  };
  setters[key](value);
  const now = Date.now();
  targets.setLastUpdatedAt?.(now);
  if (useCache && locId) {
    writeDashboardCache(locId, { [key]: value } as DashboardSnapshotPatch, now);
  }
}

/**
 * Coordinates location-scoped dashboard fetches with progressive independent
 * settling, stale-while-revalidate localStorage hydration, deferred secondary
 * tab fetches, and a monotonic sequence guard preventing city-switch leaks.
 */
export function createDashboardLoader(
  targets: DashboardLoadTargets,
  fetcher: DashboardFetcher = fetchDashboardEndpoint
) {
  let loadSeq = 0;
  let activeController: AbortController | null = null;
  let cancelIdle: (() => void) | null = null;
  let currentLocId: string | null = null;
  let currentUrls: DashboardEndpointUrls | null = null;
  let currentUseCache = true;
  let startedDeferred = new Set<EndpointKey>();
  let errorMap: ErrorMap = new Map();

  function runEndpoint(spec: EndpointSpec, seq: number, signal: AbortSignal): Promise<void> {
    if (!currentUrls) return Promise.resolve();
    return fetcher<unknown>(currentUrls[spec.key], signal)
      .then((value) => {
        if (seq !== loadSeq) return;
        errorMap.delete(spec.key);
        applyEndpointValue(targets, spec.key, value, currentLocId, currentUseCache);
        if (spec.key === "observations" || spec.key === "forecast") targets.setLoading(false);
        publishErrorMap(targets, errorMap);
      })
      .catch(() => {
        if (seq !== loadSeq) return;
        errorMap.set(spec.key, { errLabel: spec.errLabel, area: spec.area });
        publishErrorMap(targets, errorMap);
      });
  }

  function launchDeferred(keys: readonly EndpointKey[], seq: number, signal: AbortSignal) {
    const promises: Promise<void>[] = [];
    for (const key of keys) {
      if (startedDeferred.has(key)) continue;
      const spec = DEFERRED_SPECS.find((s) => s.key === key);
      if (!spec) continue;
      startedDeferred.add(key);
      promises.push(runEndpoint(spec, seq, signal));
    }
    return promises;
  }

  function ensureTabLoaded(tab: WeatherTab): void {
    const needed = TAB_DEFERRED_KEYS[tab];
    if (needed.length === 0 || !activeController) return;
    void launchDeferred(needed, loadSeq, activeController.signal);
  }

  async function loadAll(
    loc: LocationConfig,
    options: DashboardLoadOptions = {}
  ): Promise<boolean> {
    const seq = ++loadSeq;
    activeController?.abort();
    cancelIdle?.();
    cancelIdle = null;

    const controller = new AbortController();
    activeController = controller;
    const isSameCity = currentLocId === loc.id;
    currentLocId = loc.id;
    currentUrls = buildDashboardUrls(loc);
    currentUseCache = options.useCache !== false;
    startedDeferred = new Set<EndpointKey>();
    errorMap = new Map();

    const shouldPreserve = Boolean(options.preserveData && isSameCity);
    let hasInitialData = shouldPreserve;
    if (!shouldPreserve) {
      const cached = currentUseCache ? readDashboardCache(loc.id) : null;
      if (cached && (cached.observations || cached.forecast)) {
        hydrateTargetSignals(targets, cached);
        hasInitialData = true;
      } else {
        clearTargetSignals(targets);
      }
    }

    targets.setClientErrors([]);
    targets.setFailedAreas([]);
    targets.setLoading(!hasInitialData);
    targets.setRefreshing?.(true);

    const immediatePromises = IMMEDIATE_SPECS.map((spec) =>
      runEndpoint(spec, seq, controller.signal)
    );
    const activeTabKeys = options.activeTab ? TAB_DEFERRED_KEYS[options.activeTab] : [];
    const eagerKeys: EndpointKey[] = options.eagerDeferred
      ? DEFERRED_SPECS.map((s) => s.key)
      : [...activeTabKeys];
    const eagerPromises = launchDeferred(eagerKeys, seq, controller.signal);

    // Kick off winter-map immediately in the non-blocking background so Today's
    // StormOutlookCard gets WPC point odds without slowing paint or refresh state.
    const backgroundWinter = !startedDeferred.has("winterMap")
      ? launchDeferred(["winterMap"], seq, controller.signal)
      : [];

    await Promise.all([...immediatePromises, ...eagerPromises]);
    if (seq !== loadSeq) return false;

    targets.setLoading(false);
    targets.setRefreshing?.(false);

    const remaining = DEFERRED_SPECS.map((s) => s.key).filter((k) => !startedDeferred.has(k));
    if (remaining.length > 0) {
      cancelIdle = scheduleIdle(() => {
        if (seq !== loadSeq) return;
        void launchDeferred(remaining, seq, controller.signal);
      });
    } else if (backgroundWinter.length === 0) {
      activeController = null;
    }

    return true;
  }

  function abort(): void {
    loadSeq += 1;
    activeController?.abort();
    activeController = null;
    cancelIdle?.();
    cancelIdle = null;
  }

  return { loadAll, ensureTabLoaded, abort };
}
