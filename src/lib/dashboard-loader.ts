import type { LocationConfig } from "@/lib/config/locations";
import {
  type CachedDashboardSnapshot,
  type DashboardSnapshotPatch,
  hasUsableForecast,
  isEmptyDegradedForecast,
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

export type DashboardEndpointKey =
  | "alerts"
  | "observations"
  | "forecast"
  | "ensemble"
  | "models"
  | "convective"
  | "winterMap"
  | "afd"
  | "climate";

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
  readonly setPendingEndpoints?: (value: ReadonlySet<DashboardEndpointKey>) => void;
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

type EndpointKey = DashboardEndpointKey;

type DashboardEndpointUrls = Record<EndpointKey, string>;
type ErrorMap = Map<EndpointKey, { errLabel: string; area: string }>;

export type DashboardFetcher = <T>(
  url: string,
  signal?: AbortSignal,
  options?: { readonly bypassCache?: boolean }
) => Promise<T>;

async function fetchDashboardEndpoint<T>(
  url: string,
  signal?: AbortSignal,
  options?: { readonly bypassCache?: boolean }
): Promise<T> {
  const init: RequestInit = {};
  if (signal) init.signal = signal;
  if (options?.bypassCache) init.cache = "no-cache";
  const res = await fetch(url, Object.keys(init).length > 0 ? init : undefined);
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

function applySnapshotToTargets(
  targets: DashboardLoadTargets,
  snap: CachedDashboardSnapshot | null
): void {
  targets.setAlerts?.(snap?.alerts ?? null);
  targets.setObservations(snap?.observations ?? null);
  targets.setForecast(snap?.forecast ?? null);
  targets.setEnsemble(snap?.ensemble ?? null);
  targets.setModels(snap?.models ?? null);
  targets.setAfd(snap?.afd ?? null);
  targets.setConvective(snap?.convective ?? null);
  targets.setWinterMap?.(snap?.winterMap ?? null);
  targets.setClimate(snap?.climate ?? null);
  targets.setLastUpdatedAt?.(snap?.savedAt ?? null);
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

function hydrateInitialState(
  targets: DashboardLoadTargets,
  locId: string,
  useCache: boolean
): { hasInitialData: boolean; usableForecast: ForecastApiResponse | null } {
  const cached = useCache ? readDashboardCache(locId) : null;
  if (cached && (cached.observations || cached.forecast)) {
    applySnapshotToTargets(targets, cached);
    return {
      hasInitialData: true,
      usableForecast: hasUsableForecast(cached.forecast) ? cached.forecast : null,
    };
  }
  applySnapshotToTargets(targets, null);
  return { hasInitialData: false, usableForecast: null };
}

function applyResolvedEndpoint(
  targets: DashboardLoadTargets,
  key: EndpointKey,
  value: unknown,
  ctx: {
    locId: string | null;
    useCache: boolean;
    lastUsableForecast: ForecastApiResponse | null;
  }
): ForecastApiResponse | null {
  if (key === "forecast") {
    const fc = value as ForecastApiResponse;
    if (isEmptyDegradedForecast(fc) && ctx.lastUsableForecast) {
      targets.setForecast({ ...ctx.lastUsableForecast, degradedSources: fc.degradedSources });
      targets.setLoading(false);
      return ctx.lastUsableForecast;
    }
    applyEndpointValue(targets, key, value, ctx.locId, ctx.useCache);
    targets.setLoading(false);
    return hasUsableForecast(fc) ? fc : ctx.lastUsableForecast;
  }
  applyEndpointValue(targets, key, value, ctx.locId, ctx.useCache);
  if (key === "observations") targets.setLoading(false);
  return ctx.lastUsableForecast;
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
  let currentBypassCache = false;
  let startedDeferred = new Set<EndpointKey>();
  let pendingEndpoints = new Set<EndpointKey>();
  let errorMap: ErrorMap = new Map();
  let lastUsableForecast: ForecastApiResponse | null = null;

  const publishPending = () => targets.setPendingEndpoints?.(new Set(pendingEndpoints));

  function runEndpoint(spec: EndpointSpec, seq: number, signal: AbortSignal): Promise<void> {
    if (!currentUrls) return Promise.resolve();
    pendingEndpoints.add(spec.key);
    publishPending();
    const fetchOpts = currentBypassCache ? { bypassCache: true } : undefined;
    return fetcher<unknown>(currentUrls[spec.key], signal, fetchOpts)
      .then((value) => {
        if (seq !== loadSeq) return;
        pendingEndpoints.delete(spec.key);
        publishPending();
        errorMap.delete(spec.key);
        lastUsableForecast = applyResolvedEndpoint(targets, spec.key, value, {
          locId: currentLocId,
          useCache: currentUseCache,
          lastUsableForecast,
        });
        publishErrorMap(targets, errorMap);
      })
      .catch(() => {
        if (seq !== loadSeq) return;
        pendingEndpoints.delete(spec.key);
        publishPending();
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

  function scheduleRemainingDeferred(
    seq: number,
    controller: AbortController,
    hasBgWinter: boolean
  ) {
    const remaining = DEFERRED_SPECS.map((s) => s.key).filter((k) => !startedDeferred.has(k));
    if (remaining.length > 0) {
      cancelIdle = scheduleIdle(() => {
        if (seq === loadSeq) void launchDeferred(remaining, seq, controller.signal);
      });
    } else if (!hasBgWinter) {
      activeController = null;
    }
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
    if (!isSameCity) lastUsableForecast = null;
    currentLocId = loc.id;
    currentUrls = buildDashboardUrls(loc);
    currentUseCache = options.useCache !== false;
    currentBypassCache = Boolean(options.preserveData);
    startedDeferred = new Set<EndpointKey>();
    pendingEndpoints = new Set<EndpointKey>();
    errorMap = new Map();

    const shouldPreserve = Boolean(options.preserveData && isSameCity);
    let hasInitialData = shouldPreserve;
    if (!shouldPreserve) {
      const hydrated = hydrateInitialState(targets, loc.id, currentUseCache);
      hasInitialData = hydrated.hasInitialData;
      lastUsableForecast = hydrated.usableForecast;
    }

    targets.setClientErrors([]);
    targets.setFailedAreas([]);
    targets.setLoading(!hasInitialData);
    targets.setRefreshing?.(true);

    const immediatePromises = IMMEDIATE_SPECS.map((spec) =>
      runEndpoint(spec, seq, controller.signal)
    );
    const eagerKeys: EndpointKey[] = options.eagerDeferred
      ? DEFERRED_SPECS.map((s) => s.key)
      : [...(options.activeTab ? TAB_DEFERRED_KEYS[options.activeTab] : [])];
    const eagerPromises = launchDeferred(eagerKeys, seq, controller.signal);
    const backgroundWinter = !startedDeferred.has("winterMap")
      ? launchDeferred(["winterMap"], seq, controller.signal)
      : [];

    await Promise.all([...immediatePromises, ...eagerPromises]);
    if (seq !== loadSeq) return false;

    targets.setLoading(false);
    targets.setRefreshing?.(false);
    scheduleRemainingDeferred(seq, controller, backgroundWinter.length > 0);
    return true;
  }

  function abort(): void {
    loadSeq += 1;
    activeController?.abort();
    activeController = null;
    cancelIdle?.();
    cancelIdle = null;
    pendingEndpoints.clear();
    publishPending();
  }

  return { loadAll, ensureTabLoaded, abort };
}
