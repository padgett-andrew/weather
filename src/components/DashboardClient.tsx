import { SkipLink } from "@apadgett/design/solid";
import { createEffect, createMemo, createSignal, untrack } from "solid-js";
import type { LocationConfig } from "@/lib/config/locations";
import { createDashboardLoader, type DashboardEndpointKey } from "@/lib/dashboard-loader";
import { classifyDegradation } from "@/lib/degradation";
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
import { formatTemp, useTempUnit } from "@/lib/units-preference";
import { parseWeatherUrlParams, syncWeatherUrl } from "@/lib/url-state";
import { buildWeatherNuanceSnapshot } from "@/services/domain/nuance-synthesis";
import { resolveSkyMood } from "@/services/domain/sky-mood";
import { selectCurrentHourlyPoint, selectTodayForecast } from "@/services/domain/time-window";
import { AlertBanner } from "./AlertBanner";
import { AppHeader } from "./AppHeader";
import { DashboardTabContent } from "./DashboardTabContent";
import {
  formatDashboardStatusNotice,
  useSavedLocations,
  useVisibilityAndShortcuts,
} from "./dashboard-hooks";
import { ExplainerSheet } from "./ExplainerSheet";
import { LocationSheet } from "./LocationSheet";
import { MobileBottomNav } from "./MobileBottomNav";
import type { MapModeRequest, RadarMapMode } from "./RadarMap";

const STALE_TAB_REFRESH_MS = 5 * 60_000;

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
    setClientErrors: () => undefined,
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
  const tempUnit = useTempUnit();
  const initialUrl =
    typeof window !== "undefined"
      ? parseWeatherUrlParams(window.location.search)
      : { lat: null, lon: null, tab: null };
  const initialUrlCoords =
    initialUrl.lat !== null && initialUrl.lon !== null
      ? { lat: initialUrl.lat, lon: initialUrl.lon }
      : null;

  const [activeTab, setActiveTab] = createSignal<WeatherTab>(initialUrl.tab ?? "today");
  const [preferredMapRequest, setPreferredMapRequest] = createSignal<MapModeRequest | null>(null);
  let mapRequestSeq = 0;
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
    mapRequestSeq += 1;
    setPreferredMapRequest({ mode, seq: mapRequestSeq });
    handleSelectTab("radar");
  };

  const skyMood = createMemo(() => {
    const tz = weather.forecast()?.timezone ?? activeLocation().timezone;
    const windowOpts = { timezone: tz, now: now() };
    const today = selectTodayForecast(weather.forecast()?.daily ?? [], windowOpts);
    const currentHour = selectCurrentHourlyPoint(weather.forecast()?.hourly ?? [], windowOpts);
    return resolveSkyMood({
      weatherCode: currentHour?.weatherCode ?? today?.weatherCode,
      isDay: currentHour?.isDay ?? true,
      sunrise: today?.sunrise,
      sunset: today?.sunset,
      timezone: tz,
      now: now(),
      alerts: weather.activeAlerts(),
    });
  });

  const displayTempF = createMemo(() => {
    const obs = weather.primaryObsTempF();
    if (obs !== null) return obs;
    const tz = weather.forecast()?.timezone ?? activeLocation().timezone;
    return (
      selectCurrentHourlyPoint(weather.forecast()?.hourly ?? [], { timezone: tz, now: now() })
        ?.tempF ?? null
    );
  });

  createEffect(
    () => ({ loc: activeLocation(), tempF: displayTempF(), unit: tempUnit.unit() }),
    ({ loc, tempF, unit }) => {
      if (typeof document === "undefined") return;
      const tempText = tempF !== null ? ` ${formatTemp(tempF, unit)}` : "";
      document.title = `${loc.name}${tempText} · Weather`;
    }
  );

  createEffect(
    () => ({ loc: activeLocation(), tab: activeTab(), resolving: resolvingUrlCoords() }),
    ({ loc, tab, resolving }) => {
      if (!resolving) syncWeatherUrl(loc, tab);
    }
  );

  useVisibilityAndShortcuts(weather.maybeRefreshStale, setOnline, () => setLocationSheetOpen(true));

  return (
    <div data-sky-mood={skyMood()} class="relative min-h-screen bg-bg text-text">
      <SkipLink href="#main-content" />
      <div class="sky-horizon" aria-hidden="true" />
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
          preferredMapRequest={preferredMapRequest()}
          climate={weather.climate()}
          nuance={weather.nuance()}
          primaryObsTempF={weather.primaryObsTempF()}
          now={now()}
          loading={weather.loading()}
          pendingEndpoints={weather.pendingEndpoints()}
          onOpenLocations={() => setLocationSheetOpen(true)}
          onOpenExplainer={setActiveExplainer}
          onOpenRadar={() => openMapMode("radar")}
          onOpenSnowBands={() => openMapMode("bands")}
          onOpenModels={() => handleSelectTab("models")}
        />
        <footer class="border-t border-border/50 pt-6 text-center text-xs text-muted">
          Built by Andrew Padgett ·{" "}
          <a
            href="https://apadgett.com/projects"
            class="underline-offset-4 transition hover:text-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            Portfolio →
          </a>{" "}
          ·{" "}
          <a
            href="https://github.com/padgett-andrew/weather"
            target="_blank"
            rel="noopener noreferrer"
            class="underline-offset-4 transition hover:text-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
          >
            GitHub ↗
          </a>
        </footer>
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
