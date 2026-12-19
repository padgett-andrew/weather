import { createEffect, createMemo, createSignal } from "solid-js";
import {
  type LocationConfig,
  locationConfigSchema,
  MINNEAPOLIS_LOCATION,
} from "@/lib/config/locations";
import { createDashboardLoader } from "@/lib/dashboard-loader";
import type { MeteorologyExplainer } from "@/lib/explainers";
import type {
  AfdApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";
import { buildWeatherNuanceSnapshot } from "@/services/domain/nuance-synthesis";
import { AlertBanner } from "./AlertBanner";
import { AppHeader, type WeatherTab } from "./AppHeader";
import { DashboardTabContent } from "./DashboardTabContent";
import { ExplainerSheet } from "./ExplainerSheet";
import { LocationSheet } from "./LocationSheet";
import { MobileBottomNav } from "./MobileBottomNav";

const FAVORITES_KEY = "msp-meteo:favorites:v1";
const ACTIVE_LOC_KEY = "msp-meteo:active-location:v1";
const STALE_TAB_REFRESH_MS = 5 * 60_000;

function readStoredJson(key: string): unknown {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

function readValidatedLocation(key: string, fallback: LocationConfig): LocationConfig {
  const parsed = locationConfigSchema.safeParse(readStoredJson(key));
  return parsed.success ? parsed.data : fallback;
}

function readValidatedFavorites(key: string, fallback: LocationConfig[]): LocationConfig[] {
  const raw = readStoredJson(key);
  if (!Array.isArray(raw)) return fallback;
  const valid: LocationConfig[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const parsed = locationConfigSchema.safeParse(item);
    if (parsed.success && !seen.has(parsed.data.id)) {
      seen.add(parsed.data.id);
      valid.push(parsed.data);
    }
  }
  return valid.length > 0 ? valid : fallback;
}

function writeStored(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage errors
  }
}

function useSavedLocations() {
  const initialFavs = readValidatedFavorites(FAVORITES_KEY, [MINNEAPOLIS_LOCATION]);
  const initialLoc = readValidatedLocation(ACTIVE_LOC_KEY, MINNEAPOLIS_LOCATION);
  const [activeLocation, setActiveLocation] = createSignal<LocationConfig>(initialLoc);
  const [favorites, setFavorites] = createSignal<LocationConfig[]>(initialFavs);

  const selectLocation = (loc: LocationConfig) => {
    setActiveLocation(loc);
    writeStored(ACTIVE_LOC_KEY, loc);
  };
  const toggleFavorite = (loc: LocationConfig) => {
    setFavorites((prev) => {
      const exists = prev.some((f) => f.id === loc.id);
      const next = exists ? prev.filter((f) => f.id !== loc.id) : [...prev, loc];
      writeStored(FAVORITES_KEY, next);
      return next;
    });
  };
  return { activeLocation, favorites, selectLocation, toggleFavorite };
}

function collectDegradedAreas(
  failedAreas: readonly string[],
  data: {
    observations: ObservationsApiResponse | null;
    forecast: ForecastApiResponse | null;
    ensemble: EnsembleApiResponse | null;
    models: ModelsApiResponse | null;
    convective: ConvectiveApiResponse | null;
    afd: AfdApiResponse | null;
    climate: ClimateApiResponse | null;
  }
): string[] {
  const areas = new Set<string>(failedAreas);
  if ((data.observations?.degradedSources.length ?? 0) > 0) areas.add("Observations");
  if ((data.forecast?.degradedSources.length ?? 0) > 0) areas.add("Forecast");
  if (
    (data.ensemble?.degradedSources.length ?? 0) > 0 ||
    (data.models?.degradedSources.length ?? 0) > 0
  ) {
    areas.add("Models");
  }
  if ((data.convective?.degradedSources.length ?? 0) > 0) areas.add("Radar");
  if ((data.afd?.degradedSources.length ?? 0) > 0) areas.add("Discussion");
  if ((data.climate?.degradedSources.length ?? 0) > 0) areas.add("Almanac");
  return [...areas];
}

function useVisibilityRefresh(onVisible: (now: Date) => void): void {
  createEffect(
    () => true,
    () => {
      if (typeof document === "undefined") return;
      const handler = () => {
        if (document.visibilityState === "visible") onVisible(new Date());
      };
      document.addEventListener("visibilitychange", handler);
      return () => document.removeEventListener("visibilitychange", handler);
    }
  );
}

export function DashboardClient() {
  const [activeTab, setActiveTab] = createSignal<WeatherTab>("today");
  const handleSelectTab = (tab: WeatherTab) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "instant" });
  };

  const [locationSheetOpen, setLocationSheetOpen] = createSignal(false);
  const [activeExplainer, setActiveExplainer] = createSignal<MeteorologyExplainer | null>(null);
  const { activeLocation, favorites, selectLocation, toggleFavorite } = useSavedLocations();
  const [now, setNow] = createSignal(new Date());
  let lastLoadedAt = Date.now();

  const [observations, setObservations] = createSignal<ObservationsApiResponse | null>(null);
  const [forecast, setForecast] = createSignal<ForecastApiResponse | null>(null);
  const [ensemble, setEnsemble] = createSignal<EnsembleApiResponse | null>(null);
  const [models, setModels] = createSignal<ModelsApiResponse | null>(null);
  const [afd, setAfd] = createSignal<AfdApiResponse | null>(null);
  const [convective, setConvective] = createSignal<ConvectiveApiResponse | null>(null);
  const [climate, setClimate] = createSignal<ClimateApiResponse | null>(null);
  const [clientErrors, setClientErrors] = createSignal<string[]>([]);
  const [failedAreas, setFailedAreas] = createSignal<string[]>([]);
  const [loading, setLoading] = createSignal(true);

  const dashboardLoader = createDashboardLoader({
    setObservations,
    setForecast,
    setEnsemble,
    setModels,
    setAfd,
    setConvective,
    setClimate,
    setClientErrors,
    setFailedAreas,
    setLoading,
  });

  createEffect(
    () => activeLocation(),
    (loc) => {
      void dashboardLoader.loadAll(loc);
      lastLoadedAt = Date.now();
      setNow(new Date());
    }
  );

  const handleRefresh = () => {
    lastLoadedAt = Date.now();
    setNow(new Date());
    void dashboardLoader.loadAll(activeLocation());
  };

  useVisibilityRefresh((current) => {
    setNow(current);
    if (current.getTime() - lastLoadedAt >= STALE_TAB_REFRESH_MS) {
      lastLoadedAt = current.getTime();
      void dashboardLoader.loadAll(activeLocation());
    }
  });

  const degradedSources = createMemo(() => [
    ...clientErrors(),
    ...(observations()?.degradedSources ?? []),
    ...(forecast()?.degradedSources ?? []),
    ...(ensemble()?.degradedSources ?? []),
    ...(models()?.degradedSources ?? []),
    ...(afd()?.degradedSources ?? []),
    ...(convective()?.degradedSources ?? []),
    ...(climate()?.degradedSources ?? []),
  ]);

  const degradedAreas = createMemo(() =>
    collectDegradedAreas(failedAreas(), {
      observations: observations(),
      forecast: forecast(),
      ensemble: ensemble(),
      models: models(),
      convective: convective(),
      afd: afd(),
      climate: climate(),
    })
  );

  const primaryObsTempF = createMemo(() => {
    const primary = observations()?.observations.find((o) => o.role === "primary");
    return primary?.tempF ?? null;
  });

  const nuance = createMemo(() =>
    buildWeatherNuanceSnapshot({
      observations: observations(),
      forecast: forecast(),
      ensemble: ensemble(),
      models: models(),
      climate: climate(),
      now: now(),
    })
  );

  return (
    <div data-active-tab={activeTab()} class="relative min-h-screen bg-bg text-text">
      <div class="ambient-glow" />
      <AppHeader
        activeTab={activeTab()}
        onSelectTab={handleSelectTab}
        activeLocation={activeLocation()}
        onOpenLocations={() => setLocationSheetOpen(true)}
        onRefresh={handleRefresh}
        loading={loading()}
      />
      <main class="relative z-10 mx-auto max-w-5xl space-y-8 px-4 pb-[calc(5.5rem+var(--safe-bottom))] pt-5 sm:space-y-10 sm:px-6 md:pb-12">
        <AlertBanner
          alerts={observations()?.alerts ?? []}
          degradedAreas={degradedAreas()}
          timeZone={activeLocation().timezone}
        />
        <DashboardTabContent
          activeTab={activeTab()}
          activeLocation={activeLocation()}
          observations={observations()}
          forecast={forecast()}
          ensemble={ensemble()}
          models={models()}
          afd={afd()}
          convective={convective()}
          climate={climate()}
          degradedSources={degradedSources()}
          nuance={nuance()}
          primaryObsTempF={primaryObsTempF()}
          now={now()}
          loading={loading()}
          onOpenExplainer={setActiveExplainer}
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
