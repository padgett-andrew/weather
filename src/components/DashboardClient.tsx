"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import {
  MINNEAPOLIS_LOCATION,
  type LocationConfig,
} from "@/lib/config/locations";
import {
  formatClockTime,
  type AfdApiResponse,
  type ClimateApiResponse,
  type ConvectiveApiResponse,
  type EnsembleApiResponse,
  type ForecastApiResponse,
  type ModelsApiResponse,
  type ObservationsApiResponse,
} from "@/lib/types/dashboard";
import { AfdViewer } from "./AfdViewer";
import { AiInterpreter } from "./AiInterpreter";
import { AlertBanner } from "./AlertBanner";
import { ClimateStrip } from "./ClimateStrip";
import { EnsembleChart } from "./EnsembleChart";
import { LocationBar } from "./LocationBar";
import { MetroStrip } from "./MetroStrip";
import { ModelComparison } from "./ModelComparison";
import { PanelErrorBoundary } from "./PanelErrorBoundary";
import { RadarMap } from "./RadarMap";
import { TenDayForecast } from "./TenDayForecast";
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

  // Hydrate saved favorites and last-used location from localStorage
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
      obsParams.set(
        "stations",
        loc.stations.map((s) => s.id).join(",")
      );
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

  const degradedSources = useMemo(() => {
    return [
      ...clientErrors,
      ...(observations?.degradedSources ?? []),
      ...(forecast?.degradedSources ?? []),
      ...(ensemble?.degradedSources ?? []),
      ...(models?.degradedSources ?? []),
      ...(afd?.degradedSources ?? []),
      ...(convective?.degradedSources ?? []),
      ...(climate?.degradedSources ?? []),
    ];
  }, [
    clientErrors,
    observations,
    forecast,
    ensemble,
    models,
    afd,
    convective,
    climate,
  ]);

  const primaryObsTempF = useMemo(() => {
    const primary = observations?.observations.find((o) => o.role === "primary");
    return primary?.tempF ?? null;
  }, [observations]);

  const { name, state, nwsOffice, nexradSite } = activeLocation;

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <header className="space-y-3 border-b border-slate-800 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-semibold tracking-tight text-slate-100 sm:text-2xl">
                {name}, {state} — Meteorological Dashboard
              </h1>
              <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[11px] text-sky-300">
                {nwsOffice} / {nexradSite}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              10-day &amp; hourly forecast · Ensemble PoP deconstruction · Winter
              SLR &amp; 850 hPa thermal profile · Animated {nexradSite} NEXRAD
            </p>
          </div>

          <div className="flex items-center gap-3">
            {lastRefreshed && (
              <span className="font-mono text-xs text-slate-500">
                Updated {formatClockTime(lastRefreshed)}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadAll(activeLocation)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        <LocationBar
          activeLocation={activeLocation}
          favorites={favorites}
          onSelectLocation={handleSelectLocation}
          onToggleFavorite={handleToggleFavorite}
        />
      </header>

      <AlertBanner
        alerts={observations?.alerts ?? []}
        degradedSources={degradedSources}
      />

      <div className="space-y-2">
        <PanelErrorBoundary title="Local METAR Network">
          <MetroStrip
            locationName={name}
            observations={observations?.observations ?? []}
            spread={observations?.spread ?? null}
            loading={loading}
          />
        </PanelErrorBoundary>
        <ClimateStrip climateData={climate} />
      </div>

      <PanelErrorBoundary title="10-Day Forecast">
        <TenDayForecast
          forecast={forecast}
          currentTempF={primaryObsTempF}
          loading={loading}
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

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <PanelErrorBoundary title="Why This Forecast">
            <WhyForecastCard
              ensemble={ensemble}
              models={models}
              loading={loading}
            />
          </PanelErrorBoundary>
        </div>
        <div className="lg:col-span-5">
          <PanelErrorBoundary title={`NWS ${nwsOffice} Forecast Discussion`}>
            <AfdViewer
              nwsOffice={nwsOffice}
              afd={afd?.afd ?? null}
              loading={loading}
            />
          </PanelErrorBoundary>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <PanelErrorBoundary title="72h Ensemble Spread">
          <EnsembleChart ensemble={ensemble} loading={loading} />
        </PanelErrorBoundary>
        <PanelErrorBoundary title="Winter Thermal Profile">
          <WinterRealityPanel
            winter={models?.winter ?? null}
            sourceModel={models?.primarySeries?.sourceModel ?? null}
            loading={loading}
          />
        </PanelErrorBoundary>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <PanelErrorBoundary title={`${nexradSite} NEXRAD Radar`}>
            <RadarMap
              location={activeLocation}
              convective={convective}
              alerts={observations?.alerts ?? []}
            />
          </PanelErrorBoundary>
        </div>
        <div className="lg:col-span-6">
          <PanelErrorBoundary title="Multi-Model Guidance">
            <ModelComparison modelsData={models} loading={loading} />
          </PanelErrorBoundary>
        </div>
      </div>

      <footer className="border-t border-slate-800/80 pt-4 text-center text-[11px] text-slate-500">
        Data sources: Open-Meteo (GEFS, ECMWF, ICON, NOAA NBM &amp; HRRR) · NWS
        ({nwsOffice}) · Iowa Environmental Mesonet (IEM) · NOAA SPC &amp; RCC-ACIS
      </footer>
    </main>
  );
}
