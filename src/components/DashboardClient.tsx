import { createEffect, createMemo, createSignal, Show } from "solid-js";
import { MINNEAPOLIS_LOCATION, type LocationConfig } from "@/lib/config/locations";
import {
  buildAfdExplainer,
  buildDewPointExplainer,
  buildEnsembleSpreadExplainer,
  buildModelConsensusExplainer,
  buildPopRealityExplainer,
  buildThermalSlrExplainer,
  type MeteorologyExplainer,
} from "@/lib/explainers";
import type {
  AfdApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";
import { buildWeatherNuanceSnapshot } from "@/services/nuance-synthesis";
import { shouldShowThermalProfile } from "@/services/winter-metrics";
import { AfdViewer } from "./AfdViewer";
import { AiInterpreter } from "./AiInterpreter";
import { AlertBanner } from "./AlertBanner";
import { AppHeader, type WeatherTab } from "./AppHeader";
import { ClimateStrip } from "./ClimateStrip";
import { EnsembleChart } from "./EnsembleChart";
import { ExplainerSheet } from "./ExplainerSheet";
import { LocationSheet } from "./LocationSheet";
import { MetroStrip } from "./MetroStrip";
import { MobileBottomNav } from "./MobileBottomNav";
import { ModelComparison } from "./ModelComparison";
import { PanelErrorBoundary } from "./PanelErrorBoundary";
import { RadarMap } from "./RadarMap";
import { TenDayForecast } from "./TenDayForecast";
import { TodayHeroCard } from "./TodayHeroCard";
import { WinterRealityPanel } from "./WinterRealityPanel";

const FAVORITES_KEY = "msp-meteo:favorites:v1";
const ACTIVE_LOC_KEY = "msp-meteo:active-location:v1";

async function fetchEndpoint<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

function readStored<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function DashboardClient() {
  const [activeTab, setActiveTab] = createSignal<WeatherTab>("today");
  const handleSelectTab = (tab: WeatherTab) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  };

  const [locationSheetOpen, setLocationSheetOpen] = createSignal(false);
  const [activeExplainer, setActiveExplainer] = createSignal<MeteorologyExplainer | null>(null);

  const initialFavs = readStored<LocationConfig[]>(FAVORITES_KEY, [MINNEAPOLIS_LOCATION]);
  const initialLoc = readStored<LocationConfig>(ACTIVE_LOC_KEY, MINNEAPOLIS_LOCATION);

  const [activeLocation, setActiveLocation] = createSignal<LocationConfig>(
    initialLoc && typeof initialLoc.lat === "number" ? initialLoc : MINNEAPOLIS_LOCATION
  );
  const [favorites, setFavorites] = createSignal<LocationConfig[]>(
    Array.isArray(initialFavs) && initialFavs.length > 0 ? initialFavs : [MINNEAPOLIS_LOCATION]
  );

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
  const [lastRefreshed, setLastRefreshed] = createSignal<string | null>(null);

  const handleSelectLocation = (loc: LocationConfig) => {
    setActiveLocation(loc);
    try {
      window.localStorage.setItem(ACTIVE_LOC_KEY, JSON.stringify(loc));
    } catch {
      // Ignore storage errors
    }
  };

  const handleToggleFavorite = (loc: LocationConfig) => {
    setFavorites((prev) => {
      const exists = prev.some((f) => f.id === loc.id);
      const next = exists ? prev.filter((f) => f.id !== loc.id) : [...prev, loc];
      try {
        window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  async function loadAll(loc: LocationConfig) {
    setLoading(true);
    const errors: string[] = [];
    const failed = new Set<string>();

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

    const [obsRes, fcRes, ensRes, modRes, afdRes, convRes, climRes] = await Promise.allSettled([
      fetchEndpoint<ObservationsApiResponse>(`/api/weather/observations?${obsParams.toString()}`),
      fetchEndpoint<ForecastApiResponse>(`/api/weather/forecast?${coordParams.toString()}`),
      fetchEndpoint<EnsembleApiResponse>(`/api/weather/ensemble?${coordParams.toString()}`),
      fetchEndpoint<ModelsApiResponse>(`/api/weather/models?${coordParams.toString()}`),
      fetchEndpoint<AfdApiResponse>(`/api/weather/afd?office=${encodeURIComponent(loc.nwsOffice)}`),
      fetchEndpoint<ConvectiveApiResponse>(`/api/weather/convective?${coordParams.toString()}`),
      fetchEndpoint<ClimateApiResponse>(`/api/weather/climate?${climParams.toString()}`),
    ]);

    function applyResult<T>(
      res: PromiseSettledResult<T>,
      setter: (val: T) => void,
      errLabel: string,
      area: string
    ) {
      if (res.status === "fulfilled") setter(res.value);
      else {
        errors.push(errLabel);
        failed.add(area);
      }
    }

    applyResult(obsRes, setObservations, "Observations API failed", "Observations");
    applyResult(fcRes, setForecast, "10-Day Forecast API failed", "10-Day Forecast");
    applyResult(ensRes, setEnsemble, "Ensemble API failed", "Models");
    applyResult(modRes, setModels, "Models API failed", "Models");
    applyResult(afdRes, setAfd, "AFD API failed", "Discussion");
    applyResult(convRes, setConvective, "Convective API failed", "Radar");
    applyResult(climRes, setClimate, "Climate API failed", "Climate");

    setClientErrors(errors);
    setFailedAreas([...failed]);
    setLastRefreshed(new Date().toISOString());
    setLoading(false);
  }

  createEffect(
    () => activeLocation(),
    (loc) => {
      void loadAll(loc);
    }
  );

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

  const degradedAreas = createMemo(() => {
    const areas = new Set<string>(failedAreas());
    if ((observations()?.degradedSources.length ?? 0) > 0) areas.add("Observations");
    if ((forecast()?.degradedSources.length ?? 0) > 0) areas.add("10-Day Forecast");
    if (
      (ensemble()?.degradedSources.length ?? 0) > 0 ||
      (models()?.degradedSources.length ?? 0) > 0
    ) {
      areas.add("Models");
    }
    if ((convective()?.degradedSources.length ?? 0) > 0) areas.add("Radar");
    if ((afd()?.degradedSources.length ?? 0) > 0) areas.add("Discussion");
    if ((climate()?.degradedSources.length ?? 0) > 0) areas.add("Climate");
    return [...areas];
  });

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
    })
  );

  const openPopExplainer = () => {
    const n = nuance();
    setActiveExplainer(
      buildPopRealityExplainer({
        agreementPct: n.agreementPct,
        wetMembers: n.wetMembers,
        validMembers: n.validMembers,
        conditionalP50In: n.conditionalP50In,
        conditionalP90In: n.conditionalP90In,
      })
    );
  };

  const openDewPointExplainer = () => {
    const n = nuance();
    setActiveExplainer(
      buildDewPointExplainer({
        dewpointF: n.dewPointComfort.dewpointF,
        comfortLabel: n.dewPointComfort.label,
      })
    );
  };

  const openModelsExplainer = () => {
    const n = nuance();
    setActiveExplainer(
      buildModelConsensusExplainer({
        label: n.modelConsensus.label,
        detail: n.modelConsensus.detail,
      })
    );
  };

  const openEnsembleExplainer = () => {
    const e = ensemble();
    setActiveExplainer(
      buildEnsembleSpreadExplainer({
        totalMembers: e?.totalMembers ?? 0,
        p10: e?.windows.h72.qpfIn.p10 ?? null,
        p50: e?.windows.h72.qpfIn.p50 ?? null,
        p90: e?.windows.h72.qpfIn.p90 ?? null,
      })
    );
  };

  const openThermalExplainer = () => {
    const m = models();
    setActiveExplainer(
      buildThermalSlrExplainer({
        pTypeLabel: m?.winter?.dominantPType ?? "Unavailable",
        slr: m?.winter?.estimatedSlr ?? null,
      })
    );
  };

  return (
    <div data-active-tab={activeTab()} class="relative min-h-screen bg-bg text-text">
      <div class="ambient-glow" />

      <AppHeader
        activeTab={activeTab()}
        onSelectTab={handleSelectTab}
        activeLocation={activeLocation()}
        onOpenLocations={() => setLocationSheetOpen(true)}
      />

      <main class="relative z-10 mx-auto max-w-5xl space-y-8 px-4 pb-[calc(5.5rem+var(--safe-bottom))] pt-5 sm:space-y-10 sm:px-6 md:pb-12">
        <AlertBanner
          alerts={observations()?.alerts ?? []}
          degradedAreas={degradedAreas()}
          timeZone={activeLocation().timezone}
        />

        <Show when={activeTab() === "today"}>
          <div class="space-y-8 sm:space-y-10">
            <TodayHeroCard
              location={activeLocation()}
              observations={observations()}
              forecast={forecast()}
              nuance={nuance()}
              lastRefreshed={lastRefreshed()}
              loading={loading()}
              onExplainPop={openPopExplainer}
              onExplainDewPoint={openDewPointExplainer}
              onExplainModels={openModelsExplainer}
            />

            <PanelErrorBoundary title="10-Day Forecast">
              <TenDayForecast
                forecast={forecast()}
                currentTempF={primaryObsTempF()}
                loading={loading()}
              />
            </PanelErrorBoundary>

            <ClimateStrip climateData={climate()} />
          </div>
        </Show>

        <Show when={activeTab() === "radar"}>
          <div class="space-y-8 sm:space-y-10">
            <PanelErrorBoundary title={`${activeLocation().nexradSite} Radar`}>
              <RadarMap
                location={activeLocation()}
                convective={convective()}
                alerts={observations()?.alerts ?? []}
              />
            </PanelErrorBoundary>

            <PanelErrorBoundary title="Nearby Stations">
              <MetroStrip
                observations={observations()?.observations ?? []}
                spread={observations()?.spread ?? null}
                timeZone={activeLocation().timezone}
                loading={loading()}
              />
            </PanelErrorBoundary>
          </div>
        </Show>

        <Show when={activeTab() === "models"}>
          <div class="space-y-8 sm:space-y-10">
            <PanelErrorBoundary title="72h Precipitation Spread">
              <EnsembleChart
                ensemble={ensemble()}
                loading={loading()}
                onExplain={openEnsembleExplainer}
              />
            </PanelErrorBoundary>

            <PanelErrorBoundary title="Model Comparison">
              <ModelComparison
                modelsData={models()}
                loading={loading()}
                onExplain={openModelsExplainer}
              />
            </PanelErrorBoundary>

            <Show when={shouldShowThermalProfile(models()?.winter ?? null)}>
              <PanelErrorBoundary title="Thermal Profile">
                <WinterRealityPanel
                  winter={models()?.winter ?? null}
                  loading={loading()}
                  onExplain={openThermalExplainer}
                />
              </PanelErrorBoundary>
            </Show>
          </div>
        </Show>

        <Show when={activeTab() === "discussion"}>
          <div class="space-y-8 sm:space-y-10">
            <PanelErrorBoundary title={`NWS ${activeLocation().nwsOffice} Forecast Discussion`}>
              <AfdViewer
                nwsOffice={activeLocation().nwsOffice}
                afd={afd()?.afd ?? null}
                timeZone={activeLocation().timezone}
                loading={loading()}
                onExplain={() => setActiveExplainer(buildAfdExplainer(activeLocation().nwsOffice))}
              />
            </PanelErrorBoundary>

            <PanelErrorBoundary title="Forecast Q&A">
              <AiInterpreter
                location={activeLocation()}
                observations={observations()}
                ensemble={ensemble()}
                models={models()}
                afd={afd()}
                convective={convective()}
                climate={climate()}
                degradedSources={degradedSources()}
                dataLoading={loading()}
              />
            </PanelErrorBoundary>
          </div>
        </Show>
      </main>

      <MobileBottomNav activeTab={activeTab()} onSelectTab={handleSelectTab} />

      <LocationSheet
        open={locationSheetOpen()}
        onClose={() => setLocationSheetOpen(false)}
        activeLocation={activeLocation()}
        favorites={favorites()}
        onSelectLocation={handleSelectLocation}
        onToggleFavorite={handleToggleFavorite}
      />

      <ExplainerSheet explainer={activeExplainer()} onClose={() => setActiveExplainer(null)} />
    </div>
  );
}
