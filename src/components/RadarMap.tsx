import { Slider } from "@apadgett/design/solid";
import { For, Loading, lazy, Show } from "solid-js";
import { AlertTriangle, Crosshair, Pause, Play, Radar } from "@/components/ui/Icons";
import { SegmentedControl, Skeleton } from "@/components/ui/Primitives";
import type { NexradFrame } from "@/lib/types/weather";
import { formatSpcCategory, hasSpcOutlookPolygons } from "@/services/domain/convective-format";
import { RadarMapLegend, StormReportsList } from "./RadarMapLegend";
import type { RadarMapMode } from "./radar-winter-helpers";
import { type MapModeRequest, type RadarStateInput, useRadarState } from "./use-radar-state";

export type { RadarMapMode } from "./radar-winter-helpers";
export type { MapModeRequest };

const RadarMapInner = lazy(() => import("./RadarMapInner"));

type RadarMapProps = RadarStateInput;

const MODE_OPTIONS: readonly { readonly value: RadarMapMode; readonly label: string }[] = [
  { value: "radar", label: "Live Radar" },
  { value: "bands", label: "Snow Bands" },
  { value: "shape", label: "Storm Shape" },
];

const FLOATING_BTN_CLASS =
  "pointer-events-auto inline-flex min-h-[44px] cursor-pointer items-center rounded-full bg-surface-glass/90 px-3 text-xs font-medium text-text shadow-raised backdrop-blur-md transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[34px]";

const isTouchDevice = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

export function RadarMap(props: RadarMapProps) {
  const state = useRadarState(props);
  const touch = isTouchDevice();
  const spcLabel = () => formatSpcCategory(props.convective?.spcDay1Category);
  const hasSpc = () => hasSpcOutlookPolygons(props.convective?.spcDay1GeoJson);
  const alertPolygonCount = () => props.alerts.filter((alert) => Boolean(alert.geometry)).length;
  const showControlStrip = () =>
    state.mode() === "bands" ||
    (state.mode() === "radar" && (hasSpc() || alertPolygonCount() > 0)) ||
    (state.mode() === "shape" && alertPolygonCount() > 0);

  const toggleRadarLayer = (key: "showRadar" | "showSpc" | "showAlerts") =>
    state.setRadarState((prev) => ({ ...prev, [key]: !prev[key] }));

  const layerFlags = () => ({
    frameIndex: state.safeFrameIndex(),
    preloadAdjacent: state.radarState().preloadAdjacent,
    showRadar: state.radarState().showRadar,
    showSpc: hasSpc() && state.radarState().showSpc,
    showAlerts: alertPolygonCount() > 0 && state.radarState().showAlerts,
  });

  return (
    <section class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-start gap-2">
          <Radar class="mt-1 h-4 w-4 shrink-0 text-teal-bright" />
          <div>
            <h1 class="font-display text-xl font-semibold tracking-tight text-text sm:text-2xl">
              {state.hasWinterModes() ? "Storm Map" : "Live Radar"}
            </h1>
            <Show when={state.mode() === "radar" && spcLabel()}>
              <p class="text-xs text-muted">
                Storm Outlook: <strong class="font-semibold text-text">{spcLabel()}</strong>
              </p>
            </Show>
            <Show when={props.alerts.length > 0 && alertPolygonCount() === 0}>
              <p class="text-xs text-muted">
                Active alerts cover county/zone areas (no radar polygon).
              </p>
            </Show>
          </div>
        </div>
        <Show when={state.hasWinterModes()}>
          <SegmentedControl
            value={state.mode()}
            onChange={state.setMode}
            options={MODE_OPTIONS}
            ariaLabel="Map view mode"
          />
        </Show>
      </div>

      <Show when={showControlStrip()}>
        <div class="scroll-strip flex items-center gap-1.5 text-xs">
          <Show when={state.mode() === "radar"}>
            <LayerToggle
              active={state.radarState().showRadar}
              label="Radar"
              onClick={() => toggleRadarLayer("showRadar")}
            />
            <Show when={hasSpc()}>
              <LayerToggle
                active={state.radarState().showSpc}
                label="Outlook"
                onClick={() => toggleRadarLayer("showSpc")}
              />
            </Show>
          </Show>
          <Show when={state.mode() === "bands"}>
            <For each={state.bandButtons()}>
              {(btn) => (
                <>
                  <Show when={btn.sep}>
                    <span class="mx-0.5 h-4 w-px shrink-0 bg-border" aria-hidden="true" />
                  </Show>
                  <LayerToggle active={btn.active} label={btn.label} onClick={btn.onClick} />
                </>
              )}
            </For>
          </Show>
          <Show when={alertPolygonCount() > 0}>
            <LayerToggle
              active={state.radarState().showAlerts}
              label={`Alerts (${alertPolygonCount()})`}
              onClick={() => toggleRadarLayer("showAlerts")}
            />
          </Show>
        </div>
      </Show>

      <Show
        when={
          state.mode() === "radar" &&
          state.radarState().tileDegraded &&
          state.radarState().showRadar
        }
      >
        <div
          role="status"
          aria-live="polite"
          class="flex items-center gap-2 rounded-xl bg-amber-soft px-3.5 py-2 text-xs text-amber-bright"
        >
          <AlertTriangle class="h-3.5 w-3.5 shrink-0" />
          <span>Radar imagery temporarily unavailable — clear map may not mean dry skies.</span>
        </div>
      </Show>

      <div class="relative -mx-4 overflow-hidden sm:mx-0 sm:rounded-[var(--pd-radius-card)]">
        <Loading
          fallback={
            <div
              role="status"
              aria-label="Loading radar"
              class="relative h-[58vh] min-h-[420px] w-full sm:h-[66vh]"
            >
              <Skeleton class="h-full w-full rounded-none sm:rounded-[var(--pd-radius-card)]" />
              <span
                aria-hidden="true"
                class="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-medium text-muted"
              >
                Loading radar…
              </span>
            </div>
          }
        >
          <RadarMapInner
            location={props.location}
            mode={state.mode()}
            targetZoom={state.mapView().regional ? 6 : 8}
            convective={props.convective}
            layers={layerFlags()}
            alerts={props.alerts}
            winterMap={state.winterMap()}
            bandView={state.bandView()}
            recenterSeq={state.mapView().recenterSeq}
            panUnlocked={state.mapView().panUnlocked}
            isTouchDevice={touch}
            visible={props.visible}
            onTileErrorChange={(degraded) =>
              state.setRadarState((prev) => ({ ...prev, tileDegraded: degraded }))
            }
          />
        </Loading>

        <div class="pointer-events-none absolute right-2.5 top-2.5 z-[400] flex items-center gap-1.5">
          <Show when={touch}>
            <button
              type="button"
              aria-pressed={state.mapView().panUnlocked ? "true" : "false"}
              onClick={() =>
                state.setMapView((prev) => ({ ...prev, panUnlocked: !prev.panUnlocked }))
              }
              class={FLOATING_BTN_CLASS}
            >
              {state.mapView().panUnlocked ? "Lock scroll" : "Pan map"}
            </button>
          </Show>
          <button
            type="button"
            onClick={() => state.setMapView((prev) => ({ ...prev, regional: !prev.regional }))}
            aria-label={
              state.mapView().regional
                ? "Local — switch to local zoom"
                : "Regional — switch to regional zoom"
            }
            title={state.mapView().regional ? "Zoom in to local view" : "Zoom out to regional view"}
            class={FLOATING_BTN_CLASS}
          >
            {state.mapView().regional ? "Local" : "Regional"}
          </button>
          <button
            type="button"
            onClick={() =>
              state.setMapView((prev) => ({ ...prev, recenterSeq: prev.recenterSeq + 1 }))
            }
            aria-label="Recenter radar map"
            title="Recenter map"
            class="pointer-events-auto inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-surface-glass/90 text-text shadow-raised backdrop-blur-md transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:h-9 sm:w-9"
          >
            <Crosshair class="h-4 w-4" />
          </button>
        </div>

        <Show when={state.mode() === "radar" && state.frames().length > 0}>
          <div class="pointer-events-none absolute inset-x-3 bottom-6 z-[400] sm:inset-x-4">
            <RadarPlaybackBar
              frames={state.frames()}
              index={state.safeFrameIndex()}
              playing={state.radarState().playing}
              fastSpeed={state.radarState().fastSpeed}
              onTogglePlay={() =>
                state.setRadarState((prev) => ({
                  ...prev,
                  preloadAdjacent: true,
                  playing: !prev.playing,
                }))
              }
              onToggleSpeed={() =>
                state.setRadarState((prev) => ({ ...prev, fastSpeed: !prev.fastSpeed }))
              }
              onSeek={(idx) =>
                state.setRadarState((prev) => ({
                  ...prev,
                  preloadAdjacent: true,
                  playing: false,
                  frameIndex: idx,
                }))
              }
            />
          </div>
        </Show>
      </div>

      <RadarMapLegend
        mode={state.mode()}
        hasRadarFrames={state.frames().length > 0}
        winterMap={state.winterMap()}
        bandView={state.bandView()}
        timeZone={props.location.timezone}
      />

      <Show
        when={state.mode() === "radar" && (props.convective?.localStormReports.length ?? 0) > 0}
      >
        <StormReportsList
          reports={props.convective!.localStormReports}
          timeZone={props.location.timezone}
        />
      </Show>
    </section>
  );
}

function RadarPlaybackBar(props: {
  readonly frames: readonly NexradFrame[];
  readonly index: number;
  readonly playing: boolean;
  readonly fastSpeed: boolean;
  readonly onTogglePlay: () => void;
  readonly onToggleSpeed: () => void;
  readonly onSeek: (idx: number) => void;
}) {
  const activeFrame = () => props.frames[props.index];
  return (
    <div class="pointer-events-auto mx-auto flex max-w-2xl items-center gap-2.5 rounded-2xl bg-surface-glass/90 px-3 py-1.5 shadow-raised backdrop-blur-md">
      <button
        type="button"
        onClick={() => props.onTogglePlay()}
        aria-label={props.playing ? "Pause radar loop" : "Play radar loop"}
        class="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-accent-solid px-3.5 py-2 text-xs font-semibold text-on-accent-solid transition hover:bg-accent-solid-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[34px] sm:py-1.5"
      >
        <Show when={props.playing} fallback={<Play class="h-3.5 w-3.5" />}>
          <Pause class="h-3.5 w-3.5" />
        </Show>
        <span>{props.playing ? "Pause" : "Play"}</span>
      </button>

      <Slider
        value={props.index}
        min={0}
        max={Math.max(0, props.frames.length - 1)}
        step={1}
        ariaLabel="Radar frame timeline"
        onChange={(next) => props.onSeek(Math.round(next))}
        class="min-w-0 flex-1"
      />

      <button
        type="button"
        onClick={() => props.onToggleSpeed()}
        aria-label={`Loop speed ${props.fastSpeed ? "2x" : "1x"}`}
        class="num hidden min-h-[34px] shrink-0 cursor-pointer items-center rounded-full bg-surface-calm px-2.5 text-[11px] font-semibold text-text-secondary transition hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:inline-flex"
      >
        {props.fastSpeed ? "2×" : "1×"}
      </button>

      <span class="num w-12 shrink-0 text-right text-xs font-semibold text-teal-bright">
        {activeFrame()?.label ?? "Live"}
      </span>
    </div>
  );
}

function LayerToggle(props: {
  readonly active: boolean;
  readonly label: string;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={props.active ? "true" : "false"}
      onClick={() => props.onClick()}
      class={[
        "min-h-[44px] shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[32px] sm:px-3 sm:py-1",
        props.active
          ? "bg-teal-soft text-teal-bright"
          : "bg-surface-calm text-muted hover:text-text",
      ]}
    >
      {props.label}
    </button>
  );
}
