import { Show } from "solid-js";
import type { LocationConfig } from "@/lib/config/locations";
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
import type { WeatherNuanceSnapshot } from "@/services/domain/nuance-synthesis";
import { shouldShowThermalProfile } from "@/services/domain/winter-metrics";
import { AfdViewer } from "./AfdViewer";
import { AiInterpreter } from "./AiInterpreter";
import type { WeatherTab } from "./AppHeader";
import { ClimateStrip } from "./ClimateStrip";
import { EnsembleChart } from "./EnsembleChart";
import { MetroStrip } from "./MetroStrip";
import { ModelComparison } from "./ModelComparison";
import { PanelErrorBoundary } from "./PanelErrorBoundary";
import { RadarMap } from "./RadarMap";
import { TenDayForecast } from "./TenDayForecast";
import { TodayHeroCard } from "./TodayHeroCard";
import { WinterRealityPanel } from "./WinterRealityPanel";

export interface DashboardTabContentProps {
  readonly activeTab: WeatherTab;
  readonly activeLocation: LocationConfig;
  readonly observations: ObservationsApiResponse | null;
  readonly forecast: ForecastApiResponse | null;
  readonly ensemble: EnsembleApiResponse | null;
  readonly models: ModelsApiResponse | null;
  readonly afd: AfdApiResponse | null;
  readonly convective: ConvectiveApiResponse | null;
  readonly climate: ClimateApiResponse | null;
  readonly degradedSources: readonly string[];
  readonly nuance: WeatherNuanceSnapshot;
  readonly primaryObsTempF: number | null;
  readonly now: Date;
  readonly loading: boolean;
  readonly onOpenExplainer: (explainer: MeteorologyExplainer) => void;
}

export function DashboardTabContent(props: DashboardTabContentProps) {
  const openPopExplainer = () => {
    const n = props.nuance;
    props.onOpenExplainer(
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
    const n = props.nuance;
    props.onOpenExplainer(
      buildDewPointExplainer({
        dewpointF: n.dewPointComfort.dewpointF,
        comfortLabel: n.dewPointComfort.label,
      })
    );
  };
  const openModelsExplainer = () => {
    const n = props.nuance;
    props.onOpenExplainer(
      buildModelConsensusExplainer({
        label: n.modelConsensus.label,
        detail: n.modelConsensus.detail,
      })
    );
  };
  const openEnsembleExplainer = () => {
    const e = props.ensemble;
    props.onOpenExplainer(
      buildEnsembleSpreadExplainer({
        totalMembers: e?.totalMembers ?? 0,
        p10: e?.windows.h72.qpfIn.p10 ?? null,
        p50: e?.windows.h72.qpfIn.p50 ?? null,
        p90: e?.windows.h72.qpfIn.p90 ?? null,
      })
    );
  };
  const openThermalExplainer = () => {
    const m = props.models;
    props.onOpenExplainer(
      buildThermalSlrExplainer({
        pTypeLabel: m?.winter?.dominantPType ?? "Unavailable",
        slr: m?.winter?.estimatedSlr ?? null,
      })
    );
  };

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
            onExplainPop={openPopExplainer}
            onExplainDewPoint={openDewPointExplainer}
            onExplainModels={openModelsExplainer}
          />
          <PanelErrorBoundary title="10-Day Forecast">
            <TenDayForecast
              locationId={props.activeLocation.id}
              forecast={props.forecast}
              currentTempF={props.primaryObsTempF}
              now={props.now}
              loading={props.loading}
            />
          </PanelErrorBoundary>
          <ClimateStrip climateData={props.climate} />
        </div>
      </Show>

      <Show when={props.activeTab === "radar"}>
        <div class="space-y-8 sm:space-y-10">
          <PanelErrorBoundary title="Radar">
            <RadarMap
              location={props.activeLocation}
              convective={props.convective}
              alerts={props.observations?.alerts ?? []}
            />
          </PanelErrorBoundary>
          <PanelErrorBoundary title="Nearby Stations">
            <MetroStrip
              observations={props.observations?.observations ?? []}
              stations={props.activeLocation.stations}
              timeZone={props.activeLocation.timezone}
              loading={props.loading}
            />
          </PanelErrorBoundary>
        </div>
      </Show>

      <Show when={props.activeTab === "models"}>
        <div class="space-y-8 sm:space-y-10">
          <PanelErrorBoundary title="72h Precipitation Spread">
            <EnsembleChart
              ensemble={props.ensemble}
              loading={props.loading}
              onExplain={openEnsembleExplainer}
            />
          </PanelErrorBoundary>
          <PanelErrorBoundary title="Model Comparison">
            <ModelComparison
              modelsData={props.models}
              loading={props.loading}
              onExplain={openModelsExplainer}
            />
          </PanelErrorBoundary>
          <Show when={shouldShowThermalProfile(props.models?.winter ?? null)}>
            <PanelErrorBoundary title="Thermal Profile">
              <WinterRealityPanel
                winter={props.models?.winter ?? null}
                loading={props.loading}
                onExplain={openThermalExplainer}
              />
            </PanelErrorBoundary>
          </Show>
        </div>
      </Show>

      <Show when={props.activeTab === "discussion"}>
        <div class="space-y-8 sm:space-y-10">
          <PanelErrorBoundary title={`NWS ${props.activeLocation.nwsOffice} Discussion`}>
            <AfdViewer
              nwsOffice={props.activeLocation.nwsOffice}
              afd={props.afd?.afd ?? null}
              timeZone={props.activeLocation.timezone}
              loading={props.loading}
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
