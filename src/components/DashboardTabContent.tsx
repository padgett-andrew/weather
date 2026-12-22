import { createEffect, createSignal, Show } from "solid-js";
import type { LocationConfig } from "@/lib/config/locations";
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
import { RadarMap, type RadarMapMode } from "./RadarMap";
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
  readonly preferredMapMode?: RadarMapMode | null;
  readonly climate: ClimateApiResponse | null;
  readonly degradedSources: readonly string[];
  readonly nuance: WeatherNuanceSnapshot;
  readonly primaryObsTempF: number | null;
  readonly now: Date;
  readonly loading: boolean;
  readonly pendingEndpoints?: ReadonlySet<DashboardEndpointKey>;
  readonly onOpenExplainer: (explainer: MeteorologyExplainer) => void;
  readonly onOpenSnowBands?: () => void;
  readonly onOpenModels?: () => void;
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
  const [discussionMounted, setDiscussionMounted] = createSignal(false);
  const explain = createTabExplainers(props);

  createEffect(
    () => props.activeTab,
    (tab) => {
      if (tab === "radar") setRadarMounted(true);
      if (tab === "discussion") setDiscussionMounted(true);
    }
  );

  const isPending = (key: DashboardEndpointKey) => props.pendingEndpoints?.has(key) ?? false;
  const forecastLoading = () => props.loading || (isPending("forecast") && !props.forecast);
  const ensembleLoading = () => props.loading || (isPending("ensemble") && !props.ensemble);
  const modelsLoading = () => props.loading || (isPending("models") && !props.models);
  const observationsLoading = () =>
    props.loading || (isPending("observations") && !props.observations);
  const afdLoading = () => props.loading || (isPending("afd") && !props.afd);

  return (
    <>
      <Show when={props.activeTab === "today"}>
        <div class="space-y-8 sm:space-y-10">
          <TodayHeroCard
            location={props.activeLocation}
            observations={props.observations}
            forecast={props.forecast}
            nuance={props.nuance}
            now={props.now}
            loading={props.loading}
            outlookLoading={ensembleLoading()}
            onExplainPop={explain.pop}
            onExplainDewPoint={explain.dewPoint}
            onExplainModels={explain.models}
          />
          <StormOutlookCard
            briefing={props.nuance.upcomingStorm}
            onOpenSnowBands={() => props.onOpenSnowBands?.()}
            onOpenModels={() => props.onOpenModels?.()}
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
      </Show>

      <Show when={radarMounted()}>
        <div
          class={props.activeTab === "radar" ? "space-y-8 sm:space-y-10" : "hidden"}
          aria-hidden={props.activeTab !== "radar" ? "true" : undefined}
        >
          <PanelErrorBoundary title="Radar">
            <RadarMap
              location={props.activeLocation}
              convective={props.convective}
              winterMap={props.winterMap}
              preferredMode={props.preferredMapMode}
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
        </div>
      </Show>

      <Show when={props.activeTab === "models"}>
        <div class="space-y-8 sm:space-y-10">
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
          <PanelErrorBoundary title="Forecast Q&A">
            <AiInterpreter
              location={props.activeLocation}
              observations={props.observations}
              ensemble={props.ensemble}
              models={props.models}
              afd={props.afd}
              convective={props.convective}
              climate={props.climate}
              degradedSources={props.degradedSources}
              dataLoading={props.loading}
            />
          </PanelErrorBoundary>
        </div>
      </Show>
    </>
  );
}
