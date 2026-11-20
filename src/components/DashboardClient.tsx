"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { MINNEAPOLIS_LOCATION } from "@/lib/config/locations";
import {
  formatClockTime,
  type AfdApiResponse,
  type ClimateApiResponse,
  type ConvectiveApiResponse,
  type EnsembleApiResponse,
  type ModelsApiResponse,
  type ObservationsApiResponse,
} from "@/lib/types/dashboard";
import { AfdViewer } from "./AfdViewer";
import { AiInterpreter } from "./AiInterpreter";
import { AlertBanner } from "./AlertBanner";
import { ClimateStrip } from "./ClimateStrip";
import { EnsembleChart } from "./EnsembleChart";
import { MetroStrip } from "./MetroStrip";
import { ModelComparison } from "./ModelComparison";
import { PanelErrorBoundary } from "./PanelErrorBoundary";
import { RadarMap } from "./RadarMap";
import { WhyForecastCard } from "./WhyForecastCard";
import { WinterRealityPanel } from "./WinterRealityPanel";

async function fetchEndpoint<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export function DashboardClient() {
  const [observations, setObservations] =
    useState<ObservationsApiResponse | null>(null);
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

  const loadAll = useCallback(async () => {
    setLoading(true);
    const errors: string[] = [];

    const [obsRes, ensRes, modRes, afdRes, convRes, climRes] =
      await Promise.allSettled([
        fetchEndpoint<ObservationsApiResponse>("/api/weather/observations"),
        fetchEndpoint<EnsembleApiResponse>("/api/weather/ensemble"),
        fetchEndpoint<ModelsApiResponse>("/api/weather/models"),
        fetchEndpoint<AfdApiResponse>("/api/weather/afd"),
        fetchEndpoint<ConvectiveApiResponse>("/api/weather/convective"),
        fetchEndpoint<ClimateApiResponse>("/api/weather/climate"),
      ]);

    if (obsRes.status === "fulfilled") setObservations(obsRes.value);
    else errors.push("Observations API failed");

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
    void loadAll();
  }, [loadAll]);

  const degradedSources = useMemo(() => {
    return [
      ...clientErrors,
      ...(observations?.degradedSources ?? []),
      ...(ensemble?.degradedSources ?? []),
      ...(models?.degradedSources ?? []),
      ...(afd?.degradedSources ?? []),
      ...(convective?.degradedSources ?? []),
      ...(climate?.degradedSources ?? []),
    ];
  }, [clientErrors, observations, ensemble, models, afd, convective, climate]);

  const { name, state, nwsOffice, nexradSite } = MINNEAPOLIS_LOCATION;

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-slate-100 sm:text-2xl">
              {name}, {state} — Meteorological Dashboard
            </h1>
            <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[11px] text-sky-300">
              {nwsOffice} / {nexradSite}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Ensemble PoP deconstruction · Winter SLR &amp; 850 hPa thermal profile ·
            Multi-model guidance · Animated KMPX NEXRAD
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
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </header>

      <AlertBanner
        alerts={observations?.alerts ?? []}
        degradedSources={degradedSources}
      />

      <PanelErrorBoundary title="Twin Cities METAR Network">
        <MetroStrip
          observations={observations?.observations ?? []}
          spread={observations?.spread ?? null}
          loading={loading}
        />
      </PanelErrorBoundary>

      <PanelErrorBoundary title="Daily Climatology">
        <ClimateStrip
          climateData={climate}
          observations={observations}
          models={models}
        />
      </PanelErrorBoundary>

      <PanelErrorBoundary title="AI Meteorologist Briefing">
        <AiInterpreter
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
          <PanelErrorBoundary title="NWS MPX Forecast Discussion">
            <AfdViewer afd={afd?.afd ?? null} loading={loading} />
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
          <PanelErrorBoundary title="KMPX NEXRAD Radar">
            <RadarMap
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
        Twin Cities (MPX) · Iowa Environmental Mesonet (IEM) &amp; NOAA SPC
      </footer>
    </main>
  );
}
