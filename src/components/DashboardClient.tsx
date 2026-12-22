import { SkipLink } from "@apadgett/design/solid";
import { createEffect, createMemo, createSignal, untrack } from "solid-js";
import {
  type LocationConfig,
  locationConfigSchema,
  MINNEAPOLIS_LOCATION,
} from "@/lib/config/locations";
import { formatRelativeAge } from "@/lib/dashboard-cache";
import { createDashboardLoader, type DashboardEndpointKey } from "@/lib/dashboard-loader";
import { classifyDegradation, collectDegradedSources } from "@/lib/degradation";
import type { MeteorologyExplainer } from "@/lib/explainers";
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
import {
  findMatchingLocation,
  parseWeatherUrlParams,
  readValidatedFavorites,
  readValidatedLocation,
  syncWeatherUrl,
  writeStoredJson,
} from "@/lib/url-state";
import { buildWeatherNuanceSnapshot } from "@/services/domain/nuance-synthesis";
import { AlertBanner } from "./AlertBanner";
import { AppHeader } from "./AppHeader";
import { DashboardTabContent } from "./DashboardTabContent";
import { ExplainerSheet } from "./ExplainerSheet";
import { LocationSheet } from "./LocationSheet";
import { MobileBottomNav } from "./MobileBottomNav";
import type { RadarMapMode } from "./RadarMap";

const FAVORITES_KEY = "msp-meteo:favorites:v1";
const ACTIVE_LOC_KEY = "msp-meteo:active-location:v1";
const STALE_TAB_REFRESH_MS = 5 * 60_000;
const STALE_CACHE_NOTICE_MS = 30 * 60_000;

function useSavedLocations(urlCoords: { readonly lat: number; readonly lon: number } | null) {
  const initialFavs = readValidatedFavorites(FAVORITES_KEY, [MINNEAPOLIS_LOCATION]);
  const storedLoc = readValidatedLocation(ACTIVE_LOC_KEY, MINNEAPOLIS_LOCATION);
  const urlMatch = urlCoords
    ? findMatchingLocation(urlCoords.lat, urlCoords.lon, [storedLoc, ...initialFavs])
    : null;
  const [activeLocation, setActiveLocation] = createSignal<LocationConfig>(urlMatch ?? storedLoc);
  const [favorites, setFavorites] = createSignal<LocationConfig[]>(initialFavs);
  const [resolvingUrlCoords, setResolvingUrlCoords] = createSignal(Boolean(urlCoords && !urlMatch));

  const selectLocation = (loc: LocationConfig) => {
    setActiveLocation(loc);
    writeStoredJson(ACTIVE_LOC_KEY, loc);
  };
  const toggleFavorite = (loc: LocationConfig) => {
    setFavorites((prev) => {
      const next = prev.some((f) => f.id === loc.id)
        ? prev.filter((f) => f.id !== loc.id)
        : [...prev, loc];
      writeStoredJson(FAVORITES_KEY, next);
      return next;
    });
  };

  createEffect(
    () => true,
    () => {
      if (!urlCoords || urlMatch || typeof window === "undefined") return;
      const controller = new AbortController();
      const params = new URLSearchParams({
        lat: String(urlCoords.lat),
        lon: String(urlCoords.lon),
      });
      void fetch(`/api/location/resolve?${params.toString()}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((raw: unknown) => {
          const loc =
            raw && typeof raw === "object" ? (raw as { location?: unknown }).location : undefined;
          const parsed = locationConfigSchema.safeParse(loc);
          if (parsed.success) selectLocation(parsed.data);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!controller.signal.aborted) setResolvingUrlCoords(false);
        });
      return () => controller.abort();
    }
  );

  return { activeLocation, favorites, selectLocation, toggleFavorite, resolvingUrlCoords };
}

function useVisibilityAndOnline(
  onVisible: (now: Date) => void,
  onOnlineChange: (online: boolean) => void
): void {
  createEffect(
    () => true,
    () => {
      if (typeof document === "undefined" || typeof window === "undefined") return;
      const handleVisibility = () => {
        if (document.visibilityState === "visible") onVisible(new Date());
      };
      const handleOnline = () => {
        onOnlineChange(true);
        onVisible(new Date());
      };
      const handleOffline = () => onOnlineChange(false);

      document.addEventListener("visibilitychange", handleVisibility);
      window.addEventListener("online", handleOnline);
      window.addEventListener("offline", handleOffline);
      return () => {
        document.removeEventListener("visibilitychange", handleVisibility);
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", handleOffline);
      };
    }
  );
}

function formatDashboardStatusNotice(
  online: boolean,
  updated: number | null,
  refreshing: boolean,
  nowMs: number
): string | null {
  if (!online) {
    return updated
      ? `Offline · Updated ${formatRelativeAge(updated, nowMs)}`
      : "Offline · Showing saved forecast when available";
  }
  if (updated && !refreshing && nowMs - updated > STALE_CACHE_NOTICE_MS) {
    return `Updated ${formatRelativeAge(updated, nowMs)}`;
  }
  return null;
}

function useWeatherData(
  activeLocation: () => LocationConfig,
  activeTab: () => WeatherTab,
  now: () => Date,
  setNow: (d: Date) => void,
  online: () => boolean,
  resolvingUrlCoords: () => boolean
) {
  let lastLoadedAt = Date.now();
  const [alertsData, setAlertsData] = createSignal<AlertsApiResponse | null>(null);
  const [observations, setObservations] = createSignal<ObservationsApiResponse | null>(null);
  const [forecast, setForecast] = createSignal<ForecastApiResponse | null>(null);
  const [ensemble, setEnsemble] = createSignal<EnsembleApiResponse | null>(null);
  const [models, setModels] = createSignal<ModelsApiResponse | null>(null);
  const [afd, setAfd] = createSignal<AfdApiResponse | null>(null);
  const [convective, setConvective] = createSignal<ConvectiveApiResponse | null>(null);
  const [winterMap, setWinterMap] = createSignal<WinterMapApiResponse | null>(null);
  const [climate, setClimate] = createSignal<ClimateApiResponse | null>(null);
  const [clientErrors, setClientErrors] = createSignal<string[]>([]);
  const [failedAreas, setFailedAreas] = createSignal<string[]>([]);
  const [loading, setLoading] = createSignal(true);
  const [refreshing, setRefreshing] = createSignal(false);
  const [pendingEndpoints, setPendingEndpoints] = createSignal<ReadonlySet<DashboardEndpointKey>>(
    new Set()
  );
  const [lastUpdatedAt, setLastUpdatedAt] = createSignal<number | null>(null);

  const dashboardLoader = createDashboardLoader({
    setAlerts: setAlertsData,
    setObservations,
    setForecast,
    setEnsemble,
    setModels,
    setAfd,
    setConvective,
    setWinterMap,
    setClimate,
    setClientErrors,
    setFailedAreas,
    setLoading,
    setRefreshing,
    setPendingEndpoints,
    setLastUpdatedAt,
  });

  createEffect(
    () => ({ loc: activeLocation(), resolving: resolvingUrlCoords() }),
    ({ loc, resolving }) => {
      if (resolving) return;
      void dashboardLoader.loadAll(loc, { activeTab: untrack(activeTab) });
      lastLoadedAt = Date.now();
      setNow(new Date());
    }
  );
  createEffect(
    () => true,
    () => () => dashboardLoader.abort()
  );

  const refresh = () => {
    if (resolvingUrlCoords()) return;
    lastLoadedAt = Date.now();
    setNow(new Date());
    void dashboardLoader.loadAll(activeLocation(), { preserveData: true, activeTab: activeTab() });
  };
  const maybeRefreshStale = (current: Date) => {
    setNow(current);
    if (resolvingUrlCoords() || current.getTime() - lastLoadedAt < STALE_TAB_REFRESH_MS) return;
    lastLoadedAt = current.getTime();
    void dashboardLoader.loadAll(activeLocation(), { preserveData: true, activeTab: activeTab() });
  };

  const activeAlerts = createMemo(() => alertsData()?.alerts ?? observations()?.alerts ?? []);
  const degradedSources = createMemo(() =>
    collectDegradedSources(clientErrors(), [
      alertsData(),
      observations(),
      forecast(),
      ensemble(),
      models(),
      afd(),
      convective(),
      winterMap(),
      climate(),
    ])
  );
  const degradation = createMemo(() =>
    classifyDegradation(failedAreas(), {
      alerts: alertsData(),
      observations: observations(),
      forecast: forecast(),
      ensemble: ensemble(),
      models: models(),
      convective: convective(),
      afd: afd(),
      climate: climate(),
    })
  );
  const statusNotice = createMemo(() =>
    formatDashboardStatusNotice(online(), lastUpdatedAt(), refreshing(), now().getTime())
  );
  const primaryObsTempF = createMemo(
    () => observations()?.observations.find((o) => o.role === "primary")?.tempF ?? null
  );
  const nuance = createMemo(() =>
    buildWeatherNuanceSnapshot({
      alerts: activeAlerts(),
      observations: observations(),
      forecast: forecast(),
      ensemble: ensemble(),
      models: models(),
      climate: climate(),
      winterMap: winterMap(),
      now: now(),
    })
  );

  return {
    observations,
    forecast,
    ensemble,
    models,
    afd,
    convective,
    winterMap,
    climate,
    loading,
    refreshing,
    pendingEndpoints,
    activeAlerts,
    degradedSources,
    degradation,
    statusNotice,
    primaryObsTempF,
    nuance,
    refresh,
    maybeRefreshStale,
    ensureTabLoaded: dashboardLoader.ensureTabLoaded,
  };
}

export function DashboardClient() {
  const initialUrl =
    typeof window !== "undefined"
      ? parseWeatherUrlParams(window.location.search)
      : { lat: null, lon: null, tab: null };
  const initialUrlCoords =
    initialUrl.lat !== null && initialUrl.lon !== null
      ? { lat: initialUrl.lat, lon: initialUrl.lon }
      : null;

  const [activeTab, setActiveTab] = createSignal<WeatherTab>(initialUrl.tab ?? "today");
  const [preferredMapMode, setPreferredMapMode] = createSignal<RadarMapMode | null>(null);
  const [locationSheetOpen, setLocationSheetOpen] = createSignal(false);
  const [activeExplainer, setActiveExplainer] = createSignal<MeteorologyExplainer | null>(null);
  const { activeLocation, favorites, selectLocation, toggleFavorite, resolvingUrlCoords } =
    useSavedLocations(initialUrlCoords);
  const [now, setNow] = createSignal(new Date());
  const [online, setOnline] = createSignal(
    typeof navigator === "undefined" ? true : navigator.onLine
  );

  const weather = useWeatherData(
    activeLocation,
    activeTab,
    now,
    setNow,
    online,
    resolvingUrlCoords
  );

  const handleSelectTab = (tab: WeatherTab) => {
    setActiveTab(tab);
    weather.ensureTabLoaded(tab);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "instant" });
  };
  const openMapMode = (mode: RadarMapMode) => {
    setPreferredMapMode(mode);
    handleSelectTab("radar");
    if (typeof window !== "undefined") window.setTimeout(() => setPreferredMapMode(null), 0);
  };

  createEffect(
    () => ({ loc: activeLocation(), tab: activeTab(), resolving: resolvingUrlCoords() }),
    ({ loc, tab, resolving }) => {
      if (!resolving) syncWeatherUrl(loc, tab);
    }
  );

  useVisibilityAndOnline(weather.maybeRefreshStale, setOnline);

  return (
    <div data-active-tab={activeTab()} class="relative min-h-screen bg-bg text-text">
      <SkipLink href="#main-content" />
      <div class="ambient-glow" />
      <AppHeader
        activeTab={activeTab()}
        onSelectTab={handleSelectTab}
        activeLocation={activeLocation()}
        onOpenLocations={() => setLocationSheetOpen(true)}
        onRefresh={weather.refresh}
        loading={weather.refreshing()}
      />
      <main
        id="main-content"
        tabindex="-1"
        class="relative z-10 mx-auto max-w-5xl space-y-8 px-4 pb-[calc(5.5rem+var(--safe-bottom))] pt-5 sm:space-y-10 sm:px-6 md:pb-12"
      >
        <AlertBanner
          alerts={weather.activeAlerts()}
          degradedAreas={weather.degradation().primaryOutages}
          minorNotes={weather.degradation().minorNotes}
          statusNotice={weather.statusNotice()}
          timeZone={activeLocation().timezone}
          onRetry={weather.refresh}
          onViewRadar={() => openMapMode("radar")}
        />
        <DashboardTabContent
          activeTab={activeTab()}
          activeLocation={activeLocation()}
          alerts={weather.activeAlerts()}
          observations={weather.observations()}
          forecast={weather.forecast()}
          ensemble={weather.ensemble()}
          models={weather.models()}
          afd={weather.afd()}
          convective={weather.convective()}
          winterMap={weather.winterMap()}
          preferredMapMode={preferredMapMode()}
          climate={weather.climate()}
          degradedSources={weather.degradedSources()}
          nuance={weather.nuance()}
          primaryObsTempF={weather.primaryObsTempF()}
          now={now()}
          loading={weather.loading()}
          pendingEndpoints={weather.pendingEndpoints()}
          onOpenExplainer={setActiveExplainer}
          onOpenSnowBands={() => openMapMode("bands")}
          onOpenModels={() => handleSelectTab("models")}
        />
      </main>
      <MobileBottomNav activeTab={activeTab()} onSelectTab={handleSelectTab} />
      <LocationSheet
        open={locationSheetOpen()}
        onClose={() => setLocationSheetOpen(false)}
        activeLocation={activeLocation()}
        favorites={favorites()}
        onSelectLocation={selectLocation}
        onToggleFavorite={toggleFavorite}
      />
      <ExplainerSheet explainer={activeExplainer()} onClose={() => setActiveExplainer(null)} />
    </div>
  );
}
