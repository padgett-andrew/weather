import { createEffect, createSignal, Show } from "solid-js";
import { isUsLocation, type LocationConfig } from "@/lib/config/locations";
import type { DashboardEndpointKey } from "@/lib/dashboard-loader";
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
  WeatherTab,
  WinterMapApiResponse,
} from "@/lib/types/dashboard";
import type { ActiveAlert, PercentileBand } from "@/lib/types/weather";
import type { WeatherNuanceSnapshot } from "@/services/domain/nuance-synthesis";
import { shouldShowThermalProfile } from "@/services/domain/winter-metrics";
import { AfdViewer } from "./AfdViewer";
import { AiInterpreter } from "./AiInterpreter";
import { ClimateStrip } from "./ClimateStrip";
import { EnsembleChart } from "./EnsembleChart";
import { MetroStrip } from "./MetroStrip";
import { ModelComparison } from "./ModelComparison";
import { PanelErrorBoundary } from "./PanelErrorBoundary";
import { type MapModeRequest, RadarMap } from "./RadarMap";
import { RadarPreviewCard } from "./RadarPreviewCard";
import { StormOutlookCard } from "./StormOutlookCard";
import { TenDayForecast } from "./TenDayForecast";
import { TodayHeroCard } from "./TodayHeroCard";
import { WinterRealityPanel } from "./WinterRealityPanel";

export interface DashboardTabContentProps {
  readonly activeTab: WeatherTab;
  readonly activeLocation: LocationConfig;
  readonly alerts: readonly ActiveAlert[];
  readonly observations: ObservationsApiResponse | null;
  readonly forecast: ForecastApiResponse | null;
  readonly ensemble: EnsembleApiResponse | null;
  readonly models: ModelsApiResponse | null;
  readonly afd: AfdApiResponse | null;
  readonly convective: ConvectiveApiResponse | null;
  readonly winterMap?: WinterMapApiResponse | null;
  readonly preferredMapRequest?: MapModeRequest | null;
  readonly climate: ClimateApiResponse | null;
  readonly nuance: WeatherNuanceSnapshot;
  readonly primaryObsTempF: number | null;
  readonly now: Date;
  readonly loading: boolean;
  readonly pendingEndpoints?: ReadonlySet<DashboardEndpointKey>;
  readonly onOpenLocations: () => void;
  readonly onOpenExplainer: (explainer: MeteorologyExplainer) => void;
  readonly onOpenRadar: () => void;
  readonly onOpenSnowBands: () => void;
  readonly onOpenModels: () => void;
}

function createTabExplainers(props: DashboardTabContentProps) {
  const pop = () => {
    const n = props.nuance;
    const h24 = props.ensemble?.windows.h24;
    const snowLikely =
      props.models?.winter?.dominantPType === "all-snow" || (h24?.snowIn.p50 ?? 0) >= 0.3;
    props.onOpenExplainer(
      buildPopRealityExplainer({
        agreementPct: n.agreementPct,
        wetMembers: n.wetMembers,
        validMembers: n.validMembers,
        conditionalP50In: n.conditionalP50In,
        conditionalP90In: n.conditionalP90In,
        snowLikely,
        conditionalSnowP50In: h24?.conditionalSnowIn.p50 ?? null,
        conditionalSnowP90In: h24?.conditionalSnowIn.p90 ?? null,
      })
    );
  };
  const dewPoint = () => {
    const n = props.nuance;
    props.onOpenExplainer(
      buildDewPointExplainer({
        dewpointF: n.dewPointComfort.dewpointF,
        comfortLabel: n.dewPointComfort.label,
      })
    );
  };
  const models = () => {
    const n = props.nuance;
    props.onOpenExplainer(
      buildModelConsensusExplainer({
        label: n.modelConsensus.label,
        detail: n.modelConsensus.detail,
      })
    );
  };
  const ensemble = (context?: {
    readonly mode: "snow" | "qpf";
    readonly hours: number;
    readonly band: PercentileBand | null;
  }) => {
    const e = props.ensemble;
    const w = e?.windows.h96 && e.windows.h96.validMembers > 0 ? e.windows.h96 : e?.windows.h72;
    const mode = context?.mode ?? "qpf";
    const band = context?.band ?? (mode === "snow" ? w?.snowIn : w?.qpfIn) ?? null;
    props.onOpenExplainer(
      buildEnsembleSpreadExplainer({
        totalMembers: e?.totalMembers ?? 0,
        p10: band?.p10 ?? null,
        p50: band?.p50 ?? null,
        p90: band?.p90 ?? null,
        mode,
        horizonHours: context?.hours ?? w?.hours ?? 72,
        snowExceedance: w?.snowExceedance ?? null,
      })
    );
  };
  const thermal = () => {
    const m = props.models;
    props.onOpenExplainer(
      buildThermalSlrExplainer({
        pTypeLabel: m?.winter?.dominantPType ?? "Unavailable",
        slr: m?.winter?.estimatedSlr ?? null,
      })
    );
  };
  return { pop, dewPoint, models, ensemble, thermal };
}

export function DashboardTabContent(props: DashboardTabContentProps) {
  const [radarMounted, setRadarMounted] = createSignal(false);
  const [modelsMounted, setModelsMounted] = createSignal(false);
  const [discussionMounted, setDiscussionMounted] = createSignal(false);
  const explain = createTabExplainers(props);

  createEffect(
    () => props.activeTab,
    (tab) => {
      if (tab === "radar") setRadarMounted(true);
      if (tab === "models") setModelsMounted(true);
      if (tab === "discussion") setDiscussionMounted(true);
    }
  );

  const isUs = () => isUsLocation(props.activeLocation);
  const isPending = (key: DashboardEndpointKey) => props.pendingEndpoints?.has(key) ?? false;
  const forecastLoading = () => props.loading || (isPending("forecast") && !props.forecast);
  const ensembleLoading = () => props.loading || (isPending("ensemble") && !props.ensemble);
  const modelsLoading = () => props.loading || (isPending("models") && !props.models);
  const observationsLoading = () =>
    props.loading || (isPending("observations") && !props.observations);
  const afdLoading = () => props.loading || (isPending("afd") && !props.afd);

  return (
    <>
      <div
        class={props.activeTab === "today" ? "space-y-8 sm:space-y-10" : "hidden"}
        aria-hidden={props.activeTab !== "today" ? "true" : undefined}
      >
        <TodayHeroCard
          location={props.activeLocation}
          observations={props.observations}
          forecast={props.forecast}
          alerts={props.alerts}
          nuance={props.nuance}
          now={props.now}
          loading={props.loading}
          outlookLoading={ensembleLoading()}
          onOpenLocations={props.onOpenLocations}
          onExplainPop={explain.pop}
          onExplainDewPoint={explain.dewPoint}
          onExplainModels={explain.models}
        />
        <StormOutlookCard
          briefing={props.nuance.upcomingStorm}
          onOpenSnowBands={props.onOpenSnowBands}
          onOpenModels={props.onOpenModels}
        />
        <RadarPreviewCard
          location={props.activeLocation}
          convective={props.convective}
          onOpenRadar={props.onOpenRadar}
        />
        <PanelErrorBoundary title="10-Day Forecast">
          <TenDayForecast
            locationId={props.activeLocation.id}
            forecast={props.forecast}
            nwsSnow={props.forecast?.nwsSnow}
            currentTempF={props.primaryObsTempF}
            now={props.now}
            loading={forecastLoading()}
          />
        </PanelErrorBoundary>
        <ClimateStrip climateData={props.climate} />
      </div>

      <Show when={radarMounted()}>
        <div
          class={props.activeTab === "radar" ? "space-y-8 sm:space-y-10" : "hidden"}
          aria-hidden={props.activeTab !== "radar" ? "true" : undefined}
        >
          <Show
            when={isUs()}
            fallback={
              <section class="tonal-panel space-y-2 p-6">
                <h1 class="font-display text-xl font-semibold tracking-tight text-text">
                  US Radar Coverage
                </h1>
                <p class="text-sm text-text-secondary">
                  NOAA NEXRAD radar and NWS station networks cover US locations. 10-day forecasts,
                  global ensembles, multi-model comparisons, and Forecast Q&amp;A remain available
                  for {props.activeLocation.name}.
                </p>
              </section>
            }
          >
            <PanelErrorBoundary title="Radar">
              <RadarMap
                location={props.activeLocation}
                convective={props.convective}
                winterMap={props.winterMap}
                winterSummary={props.models?.winter}
                preferredModeRequest={props.preferredMapRequest}
                alerts={props.alerts}
                visible={props.activeTab === "radar"}
              />
            </PanelErrorBoundary>
            <PanelErrorBoundary title="Nearby Stations">
              <MetroStrip
                observations={props.observations?.observations ?? []}
                stations={props.activeLocation.stations}
                timeZone={props.activeLocation.timezone}
                loading={observationsLoading()}
              />
            </PanelErrorBoundary>
          </Show>
        </div>
      </Show>

      <Show when={modelsMounted()}>
        <div
          class={props.activeTab === "models" ? "space-y-8 sm:space-y-10" : "hidden"}
          aria-hidden={props.activeTab !== "models" ? "true" : undefined}
        >
          <PanelErrorBoundary title="Precipitation Spread">
            <EnsembleChart
              ensemble={props.ensemble}
              loading={ensembleLoading()}
              onExplain={explain.ensemble}
            />
          </PanelErrorBoundary>
          <PanelErrorBoundary title="Model Comparison">
            <ModelComparison
              modelsData={props.models}
              loading={modelsLoading()}
              onExplain={explain.models}
            />
          </PanelErrorBoundary>
          <Show when={shouldShowThermalProfile(props.models?.winter ?? null)}>
            <PanelErrorBoundary title="Thermal Profile">
              <WinterRealityPanel
                winter={props.models?.winter ?? null}
                nwsSnow={props.forecast?.nwsSnow}
                loading={modelsLoading()}
                onExplain={explain.thermal}
              />
            </PanelErrorBoundary>
          </Show>
        </div>
      </Show>

      <Show when={discussionMounted()}>
        <div
          class={props.activeTab === "discussion" ? "space-y-8 sm:space-y-10" : "hidden"}
          aria-hidden={props.activeTab !== "discussion" ? "true" : undefined}
        >
          <Show when={isUs()}>
            <PanelErrorBoundary title={`NWS ${props.activeLocation.nwsOffice} Discussion`}>
              <AfdViewer
                nwsOffice={props.activeLocation.nwsOffice}
                afd={props.afd?.afd ?? null}
                timeZone={props.activeLocation.timezone}
                loading={afdLoading()}
                onExplain={() =>
                  props.onOpenExplainer(buildAfdExplainer(props.activeLocation.nwsOffice))
                }
              />
            </PanelErrorBoundary>
          </Show>
          <PanelErrorBoundary title="Forecast Q&A">
            <AiInterpreter
              location={props.activeLocation}
              observations={props.observations}
              ensemble={props.ensemble}
              models={props.models}
              afd={props.afd}
              dataLoading={props.loading}
              active={props.activeTab === "discussion"}
            />
          </PanelErrorBoundary>
        </div>
      </Show>
    </>
  );
}
