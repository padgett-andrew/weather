"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  MINNEAPOLIS_LOCATION,
  type LocationConfig,
} from "@/lib/config/locations";
import {
  type AfdApiResponse,
  type ClimateApiResponse,
  type ConvectiveApiResponse,
  type EnsembleApiResponse,
  type ForecastApiResponse,
  type ModelsApiResponse,
  type ObservationsApiResponse,
} from "@/lib/types/dashboard";
import {
  buildAfdExplainer,
  buildDewPointExplainer,
  buildEnsembleSpreadExplainer,
  buildModelConsensusExplainer,
  buildPopRealityExplainer,
  buildThermalSlrExplainer,
  type MeteorologyExplainer,
} from "@/lib/explainers";
import { buildWeatherNuanceSnapshot } from "@/services/nuance-synthesis";
import { AfdViewer } from "./AfdViewer";
import { AiInterpreter } from "./AiInterpreter";
import { AlertBanner } from "./AlertBanner";
import { AppHeader, type WeatherTab } from "./AppHeader";
import { ClimateStrip } from "./ClimateStrip";
import { DeterministicBriefingCard } from "./DeterministicBriefingCard";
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
import { WhyForecastCard } from "./WhyForecastCard";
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
  const [activeTab, setActiveTab] = useState<WeatherTab>("today");
  const handleSelectTab = useCallback((tab: WeatherTab) => {
    setActiveTab(tab);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, []);
  const [locationSheetOpen, setLocationSheetOpen] = useState(false);
  const [activeExplainer, setActiveExplainer] =
    useState<MeteorologyExplainer | null>(null);

  const [activeLocation, setActiveLocation] = useState<LocationConfig>(
    MINNEAPOLIS_LOCATION
  );
  const [favorites, setFavorites] = useState<LocationConfig[]>([
    MINNEAPOLIS_LOCATION,
  ]);
  const [hydratedPrefs, setHydratedPrefs] = useState(false);

  const [observations, setObservations] =
    useState<ObservationsApiResponse | null>(null);
  const [forecast, setForecast] = useState<ForecastApiResponse | null>(null);
  const [ensemble, setEnsemble] = useState<EnsembleApiResponse | null>(null);
  const [models, setModels] = useState<ModelsApiResponse | null>(null);
  const [afd, setAfd] = useState<AfdApiResponse | null>(null);
  const [convective, setConvective] = useState<ConvectiveApiResponse | null>(
    null
  );
  const [climate, setClimate] = useState<ClimateApiResponse | null>(null);
  const [clientErrors, setClientErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastRefreshed, setLastRefreshed] = useState<string | null>(null);

  useEffect(() => {
    const savedFavs = readStored<LocationConfig[]>(FAVORITES_KEY, [
      MINNEAPOLIS_LOCATION,
    ]);
    const savedActive = readStored<LocationConfig>(
      ACTIVE_LOC_KEY,
      MINNEAPOLIS_LOCATION
    );
    if (Array.isArray(savedFavs) && savedFavs.length > 0) {
      setFavorites(savedFavs);
    }
    if (savedActive && typeof savedActive.lat === "number") {
      setActiveLocation(savedActive);
    }
    setHydratedPrefs(true);
  }, []);

  const handleSelectLocation = useCallback((loc: LocationConfig) => {
    setActiveLocation(loc);
    try {
      window.localStorage.setItem(ACTIVE_LOC_KEY, JSON.stringify(loc));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const handleToggleFavorite = useCallback((loc: LocationConfig) => {
    setFavorites((prev) => {
      const exists = prev.some((f) => f.id === loc.id);
      const next = exists
        ? prev.filter((f) => f.id !== loc.id)
        : [...prev, loc];
      try {
        window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  const loadAll = useCallback(async (loc: LocationConfig) => {
    setLoading(true);
    const errors: string[] = [];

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

    const [obsRes, fcRes, ensRes, modRes, afdRes, convRes, climRes] =
      await Promise.allSettled([
        fetchEndpoint<ObservationsApiResponse>(
          `/api/weather/observations?${obsParams.toString()}`
        ),
        fetchEndpoint<ForecastApiResponse>(
          `/api/weather/forecast?${coordParams.toString()}`
        ),
        fetchEndpoint<EnsembleApiResponse>(
          `/api/weather/ensemble?${coordParams.toString()}`
        ),
        fetchEndpoint<ModelsApiResponse>(
          `/api/weather/models?${coordParams.toString()}`
        ),
        fetchEndpoint<AfdApiResponse>(
          `/api/weather/afd?office=${encodeURIComponent(loc.nwsOffice)}`
        ),
        fetchEndpoint<ConvectiveApiResponse>(
          `/api/weather/convective?${coordParams.toString()}`
        ),
        fetchEndpoint<ClimateApiResponse>(
          `/api/weather/climate?${climParams.toString()}`
        ),
      ]);

    if (obsRes.status === "fulfilled") setObservations(obsRes.value);
    else errors.push("Observations API failed");
    if (fcRes.status === "fulfilled") setForecast(fcRes.value);
    else errors.push("10-Day Forecast API failed");
    if (ensRes.status === "fulfilled") setEnsemble(ensRes.value);
    else errors.push("Ensemble API failed");
    if (modRes.status === "fulfilled") setModels(modRes.value);
    else errors.push("Models API failed");
    if (afdRes.status === "fulfilled") setAfd(afdRes.value);
    else errors.push("AFD API failed");
    if (convRes.status === "fulfilled") setConvective(convRes.value);
    else errors.push("Convective API failed");
    if (climRes.status === "fulfilled") setClimate(climRes.value);
    else errors.push("Climate API failed");

    setClientErrors(errors);
    setLastRefreshed(new Date().toISOString());
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!hydratedPrefs) return;
    void loadAll(activeLocation);
  }, [hydratedPrefs, activeLocation, loadAll]);

  const degradedSources = useMemo(
    () => [
      ...clientErrors,
      ...(observations?.degradedSources ?? []),
      ...(forecast?.degradedSources ?? []),
      ...(ensemble?.degradedSources ?? []),
      ...(models?.degradedSources ?? []),
      ...(afd?.degradedSources ?? []),
      ...(convective?.degradedSources ?? []),
      ...(climate?.degradedSources ?? []),
    ],
    [clientErrors, observations, forecast, ensemble, models, afd, convective, climate]
  );

  const primaryObsTempF = useMemo(() => {
    const primary = observations?.observations.find((o) => o.role === "primary");
    return primary?.tempF ?? null;
  }, [observations]);

  const nuance = useMemo(
    () =>
      buildWeatherNuanceSnapshot({
        observations,
        forecast,
        ensemble,
        models,
        climate,
      }),
    [observations, forecast, ensemble, models, climate]
  );

  const openPopExplainer = () =>
    setActiveExplainer(
      buildPopRealityExplainer({
        agreementPct: nuance.agreementPct,
        wetMembers: nuance.wetMembers,
        validMembers: nuance.validMembers,
        conditionalP50In: nuance.conditionalP50In,
        conditionalP90In: nuance.conditionalP90In,
      })
    );

  const openDewPointExplainer = () =>
    setActiveExplainer(
      buildDewPointExplainer({
        dewpointF: nuance.dewPointComfort.dewpointF,
        comfortLabel: nuance.dewPointComfort.label,
      })
    );

  const openModelsExplainer = () =>
    setActiveExplainer(
      buildModelConsensusExplainer({
        label: nuance.modelConsensus.label,
        detail: nuance.modelConsensus.detail,
      })
    );

  const openEnsembleExplainer = () =>
    setActiveExplainer(
      buildEnsembleSpreadExplainer({
        totalMembers: ensemble?.totalMembers ?? 0,
        p10: ensemble?.windows.h72.qpfIn.p10 ?? null,
        p50: ensemble?.windows.h72.qpfIn.p50 ?? null,
        p90: ensemble?.windows.h72.qpfIn.p90 ?? null,
      })
    );

  const openThermalExplainer = () =>
    setActiveExplainer(
      buildThermalSlrExplainer({
        pTypeLabel: models?.winter?.dominantPType ?? "Unavailable",
        slr: models?.winter?.estimatedSlr ?? null,
      })
    );

  const { name, state, nwsOffice, nexradSite } = activeLocation;

  return (
    <div data-active-tab={activeTab} className="relative min-h-screen bg-bg text-text">
      <div className="ambient-glow" />

      <AppHeader
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        activeLocation={activeLocation}
        onOpenLocations={() => setLocationSheetOpen(true)}
        onRefresh={() => void loadAll(activeLocation)}
        loading={loading}
      />

      <main className="relative z-10 mx-auto max-w-5xl space-y-5 px-4 pb-24 pt-5 sm:px-6 md:pb-12">
        <AlertBanner
          alerts={observations?.alerts ?? []}
          degradedSources={degradedSources}
        />

        {/* TAB 1: TODAY — Glanceable Nuance Hero + PoP Deconstruction + 10-Day */}
        {activeTab === "today" && (
          <div className="space-y-5">
            <TodayHeroCard
              location={activeLocation}
              observations={observations}
              forecast={forecast}
              climate={climate}
              nuance={nuance}
              lastRefreshed={lastRefreshed}
              loading={loading}
              onSelectTab={handleSelectTab}
              onExplainPop={openPopExplainer}
              onExplainDewPoint={openDewPointExplainer}
              onExplainModels={openModelsExplainer}
            />

            <PanelErrorBoundary title="Why This Forecast">
              <WhyForecastCard
                ensemble={ensemble}
                models={models}
                loading={loading}
                onExplain={openPopExplainer}
              />
            </PanelErrorBoundary>

            <PanelErrorBoundary title="10-Day Forecast">
              <TenDayForecast
                forecast={forecast}
                currentTempF={primaryObsTempF}
                loading={loading}
              />
            </PanelErrorBoundary>

            <ClimateStrip climateData={climate} />
          </div>
        )}

        {/* TAB 2: RADAR — Live Animated NEXRAD + SPC/Alerts + Metro METARs */}
        {activeTab === "radar" && (
          <div className="space-y-5">
            <PanelErrorBoundary title={`${nexradSite} NEXRAD Radar`}>
              <RadarMap
                location={activeLocation}
                convective={convective}
                alerts={observations?.alerts ?? []}
              />
            </PanelErrorBoundary>

            <PanelErrorBoundary title="Local METAR Network">
              <MetroStrip
                locationName={name}
                observations={observations?.observations ?? []}
                spread={observations?.spread ?? null}
                loading={loading}
              />
            </PanelErrorBoundary>
          </div>
        )}

        {/* TAB 3: MODELS — Deep Meteorological Workbench */}
        {activeTab === "models" && (
          <div className="space-y-5">
            <PanelErrorBoundary title="72h Ensemble Spread">
              <EnsembleChart
                ensemble={ensemble}
                loading={loading}
                onExplain={openEnsembleExplainer}
              />
            </PanelErrorBoundary>

            <PanelErrorBoundary title="Multi-Model Guidance">
              <ModelComparison
                modelsData={models}
                loading={loading}
                onExplain={openModelsExplainer}
              />
            </PanelErrorBoundary>

            <PanelErrorBoundary title="Vertical Thermal Profile">
              <WinterRealityPanel
                winter={models?.winter ?? null}
                sourceModel={models?.primarySeries?.sourceModel ?? null}
                loading={loading}
                onExplain={openThermalExplainer}
              />
            </PanelErrorBoundary>
          </div>
        )}

        {/* TAB 4: DISCUSSION — Deterministic Synthesis + NWS AFD + AI Meteorologist */}
        {activeTab === "discussion" && (
          <div className="space-y-5">
            <DeterministicBriefingCard
              locationLabel={`${name}, ${state} · NWS ${nwsOffice}`}
              nuance={nuance}
            />

            <PanelErrorBoundary title={`NWS ${nwsOffice} Forecast Discussion`}>
              <AfdViewer
                nwsOffice={nwsOffice}
                afd={afd?.afd ?? null}
                loading={loading}
                onExplain={() => setActiveExplainer(buildAfdExplainer(nwsOffice))}
              />
            </PanelErrorBoundary>

            <PanelErrorBoundary title="AI Meteorologist Briefing">
              <AiInterpreter
                location={activeLocation}
                observations={observations}
                ensemble={ensemble}
                models={models}
                afd={afd}
                convective={convective}
                climate={climate}
                degradedSources={degradedSources}
                dataLoading={loading}
              />
            </PanelErrorBoundary>
          </div>
        )}
      </main>

      <MobileBottomNav activeTab={activeTab} onSelectTab={handleSelectTab} />

      <LocationSheet
        open={locationSheetOpen}
        onClose={() => setLocationSheetOpen(false)}
        activeLocation={activeLocation}
        favorites={favorites}
        onSelectLocation={handleSelectLocation}
        onToggleFavorite={handleToggleFavorite}
      />

      <ExplainerSheet
        explainer={activeExplainer}
        onClose={() => setActiveExplainer(null)}
      />
    </div>
  );
}
