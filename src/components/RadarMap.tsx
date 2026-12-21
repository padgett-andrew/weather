import { createEffect, createSignal, For, Loading, lazy, Show, untrack } from "solid-js";
import { AlertTriangle, Crosshair, Pause, Play, Radar } from "@/components/ui/Icons";
import { SegmentedControl, Skeleton } from "@/components/ui/Primitives";
import type { LocationConfig } from "@/lib/config/locations";
import type {
  ConvectiveApiResponse,
  WinterMapApiResponse,
  WpcStormDay,
} from "@/lib/types/dashboard";
import type { ActiveAlert, NexradFrame } from "@/lib/types/weather";
import { formatSpcCategory, hasSpcOutlookPolygons } from "@/services/domain/convective-format";
import { RadarMapLegend, StormReportsList } from "./RadarMapLegend";
import {
  getAvailablePwpfDays,
  pickDefaultBandThreshold,
  type RadarMapMode,
  resolveEffectiveDay,
  type WinterBandThreshold,
  type WinterBandView,
} from "./radar-winter-layers";

export type { RadarMapMode } from "./radar-winter-layers";

const RadarMapInner = lazy(() => import("./RadarMapInner"));

interface RadarMapProps {
  readonly location: LocationConfig;
  readonly convective: ConvectiveApiResponse | null;
  readonly alerts: readonly ActiveAlert[];
  readonly visible?: boolean;
  readonly winterMap?: WinterMapApiResponse | null;
  readonly preferredMode?: RadarMapMode | null;
}

const MODE_OPTIONS: readonly { readonly value: RadarMapMode; readonly label: string }[] = [
  { value: "radar", label: "Live Radar" },
  { value: "bands", label: "Snow Bands" },
  { value: "shape", label: "Storm Shape" },
];
const BASE_TH: readonly [WinterBandThreshold, string][] = [
  ["snow4", '4"+'],
  ["snow8", '8"+'],
  ["snow12", '12"+'],
  ["wso", "Storm Risk"],
];
const FLOAT_BTN =
  "pointer-events-auto inline-flex min-h-[44px] cursor-pointer items-center rounded-full bg-surface-elevated/90 px-3 text-xs font-medium text-text shadow-xs backdrop-blur-sm transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[34px]";
const isTouch = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

function useRadarState(props: RadarMapProps) {
  const frames = () => props.convective?.nexradFrames ?? [];
  const winterMap = () => props.winterMap ?? null;
  const init = untrack(() => props.preferredMode) ?? "radar";
  const [mode, setMode] = createSignal<RadarMapMode>(init);
  const [view, setView] = createSignal({ regional: init !== "radar", recenter: 0, pan: false });
  const [win, setWin] = createSignal({
    th: "snow4" as WinterBandThreshold,
    day: 1 as WpcStormDay,
    thSet: false,
    daySet: false,
    grid: true,
  });
  const [rad, setRad] = createSignal({
    idx: 10,
    play: false,
    preload: false,
    radar: true,
    spc: true,
    alerts: true,
    degraded: false,
  });

  createEffect(
    () => props.preferredMode,
    (p) => {
      if (p) setMode(p);
    }
  );
  createEffect(
    () => mode(),
    (m) => {
      if (m !== "radar") setRad((r) => ({ ...r, play: false }));
      setView((v) => ({ ...v, regional: m !== "radar" }));
    }
  );
  createEffect(
    () => ({ id: props.location.id, wm: winterMap() }),
    ({ wm }, prev) => {
      const reset = Boolean(prev && prev.id !== props.location.id);
      setWin((w) => {
        const thSet = reset ? false : w.thSet;
        const daySet = reset ? false : w.daySet;
        const th = wm && !thSet ? pickDefaultBandThreshold(wm) : w.th;
        const day = wm && !daySet && wm.activePwpfDay ? wm.activePwpfDay : w.day;
        return { ...w, thSet, daySet, th, day };
      });
    }
  );
  createEffect(
    () => ({
      on: rad().play && mode() === "radar" && props.visible !== false,
      len: frames().length,
    }),
    ({ on, len }) => {
      if (props.visible === false) setRad((r) => ({ ...r, play: false }));
      if (!on || len === 0) return;
      const id = window.setInterval(() => setRad((r) => ({ ...r, idx: (r.idx + 1) % len })), 650);
      return () => window.clearInterval(id);
    }
  );

  const days = () => getAvailablePwpfDays(winterMap(), win().th);
  const bandView = (): WinterBandView => ({
    threshold: win().th,
    day: resolveEffectiveDay(winterMap(), days(), win().day),
    showGrid: win().grid,
  });
  const bandButtons = () => {
    const wm = winterMap();
    const hasIce = (wm?.pwpfBands ?? []).some((b) => b.threshold === "ice025");
    const hasGrid = (wm?.regionalGrid ?? []).some((p) => (p.snow96hIn ?? 0) >= 0.5);
    const ths = hasIce
      ? [...BASE_TH.slice(0, 3), ["ice025", '0.25"+ ice'] as const, BASE_TH[3]!]
      : BASE_TH;
    const items: { label: string; active: boolean; onClick: () => void; sep?: boolean }[] = ths.map(
      ([v, label]) => ({
        label,
        active: win().th === v,
        onClick: () => setWin((w) => ({ ...w, th: v, thSet: true })),
      })
    );
    const dList = days();
    for (let i = 0; dList.length > 1 && i < dList.length; i++) {
      const d = dList[i]!;
      const onClick = () => setWin((w) => ({ ...w, day: d, daySet: true }));
      items.push({ label: `Day ${d}`, active: bandView().day === d, onClick, sep: i === 0 });
    }
    if (hasGrid) {
      const onClick = () => setWin((w) => ({ ...w, grid: !w.grid }));
      items.push({ label: "Totals", active: win().grid, onClick });
    }
    return items;
  };
  const safeIdx = () => (frames().length > 0 ? Math.min(rad().idx, frames().length - 1) : 0);
  return {
    frames,
    winterMap,
    mode,
    setMode,
    view,
    setView,
    rad,
    setRad,
    bandView,
    bandButtons,
    safeIdx,
  };
}

export function RadarMap(props: RadarMapProps) {
  const s = useRadarState(props);
  const touch = isTouch();
  const spcLabel = () => formatSpcCategory(props.convective?.spcDay1Category);
  const hasSpc = () => hasSpcOutlookPolygons(props.convective?.spcDay1GeoJson);
  const alertPolys = () => props.alerts.filter((a) => Boolean(a.geometry)).length;
  const showStrip = () =>
    s.mode() === "bands" ||
    (s.mode() === "radar" && (hasSpc() || alertPolys() > 0)) ||
    (s.mode() === "shape" && alertPolys() > 0);
  const toggleRad = (k: "radar" | "spc" | "alerts") => s.setRad((r) => ({ ...r, [k]: !r[k] }));
  const layerFlags = () => ({
    idx: s.safeIdx(),
    preload: s.rad().preload,
    radar: s.rad().radar,
    spc: hasSpc() && s.rad().spc,
    alerts: alertPolys() > 0 && s.rad().alerts,
  });

  return (
    <section class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-start gap-2">
          <Radar class="mt-1 h-4 w-4 shrink-0 text-teal-bright" />
          <div>
            <h2 class="font-display text-lg font-semibold tracking-tight text-text">Storm Map</h2>
            <Show when={s.mode() === "radar" && spcLabel()}>
              <p class="text-xs text-muted">
                Storm Outlook: <strong class="font-semibold text-text">{spcLabel()}</strong>
              </p>
            </Show>
            <Show when={props.alerts.length > 0 && alertPolys() === 0}>
              <p class="text-xs text-muted">
                Active alerts cover county/zone areas (no radar polygon).
              </p>
            </Show>
          </div>
        </div>
        <SegmentedControl
          value={s.mode()}
          onChange={s.setMode}
          options={MODE_OPTIONS}
          ariaLabel="Map view mode"
        />
      </div>

      <Show when={showStrip()}>
        <div class="scroll-strip flex items-center gap-1.5 text-xs">
          <Show when={s.mode() === "radar"}>
            <LayerToggle active={s.rad().radar} label="Radar" onClick={() => toggleRad("radar")} />
            <Show when={hasSpc()}>
              <LayerToggle active={s.rad().spc} label="Outlook" onClick={() => toggleRad("spc")} />
            </Show>
          </Show>
          <Show when={s.mode() === "bands"}>
            <For each={s.bandButtons()}>
              {(b) => (
                <>
                  <Show when={b.sep}>
                    <span class="mx-0.5 h-4 w-px shrink-0 bg-border" aria-hidden="true" />
                  </Show>
                  <LayerToggle active={b.active} label={b.label} onClick={b.onClick} />
                </>
              )}
            </For>
          </Show>
          <Show when={alertPolys() > 0}>
            <LayerToggle
              active={s.rad().alerts}
              label={`Alerts (${alertPolys()})`}
              onClick={() => toggleRad("alerts")}
            />
          </Show>
        </div>
      </Show>

      <Show when={s.mode() === "radar" && s.rad().degraded && s.rad().radar}>
        <div
          role="status"
          aria-live="polite"
          class="flex items-center gap-2 rounded-xl bg-amber-soft px-3.5 py-2 text-xs text-amber-bright"
        >
          <AlertTriangle class="h-3.5 w-3.5 shrink-0" />
          <span>Radar imagery temporarily unavailable — clear map may not mean dry skies.</span>
        </div>
      </Show>

      <div class="relative -mx-4 overflow-hidden sm:mx-0 sm:rounded-2xl">
        <Loading
          fallback={
            <div role="status" aria-label="Loading radar" class="relative h-80 w-full sm:h-96">
              <Skeleton class="h-full w-full rounded-none sm:rounded-2xl" />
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
            mode={s.mode()}
            targetZoom={s.view().regional ? 6 : 8}
            convective={props.convective}
            layers={layerFlags()}
            alerts={props.alerts}
            winterMap={s.winterMap()}
            bandView={s.bandView()}
            recenterSeq={s.view().recenter}
            panUnlocked={s.view().pan}
            isTouchDevice={touch}
            visible={props.visible}
            onTileErrorChange={(degraded) => s.setRad((r) => ({ ...r, degraded }))}
          />
        </Loading>

        <div class="pointer-events-none absolute right-2.5 top-2.5 z-[400] flex items-center gap-1.5">
          <Show when={touch}>
            <button
              type="button"
              aria-pressed={s.view().pan ? "true" : "false"}
              onClick={() => s.setView((v) => ({ ...v, pan: !v.pan }))}
              class={FLOAT_BTN}
            >
              {s.view().pan ? "Lock scroll" : "Pan map"}
            </button>
          </Show>
          <button
            type="button"
            onClick={() => s.setView((v) => ({ ...v, regional: !v.regional }))}
            aria-label={s.view().regional ? "Switch to local zoom" : "Switch to regional zoom"}
            title={s.view().regional ? "Zoom in to local view" : "Zoom out to regional view"}
            class={FLOAT_BTN}
          >
            {s.view().regional ? "Local" : "Region"}
          </button>
          <button
            type="button"
            onClick={() => s.setView((v) => ({ ...v, recenter: v.recenter + 1 }))}
            aria-label="Recenter radar map"
            title="Recenter map"
            class="pointer-events-auto inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-surface-elevated/90 text-text shadow-xs backdrop-blur-sm transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:h-9 sm:w-9"
          >
            <Crosshair class="h-4 w-4" />
          </button>
        </div>
      </div>

      <div class="space-y-2.5">
        <Show when={s.mode() === "radar" && s.frames().length > 0}>
          <RadarPlayback
            frames={s.frames()}
            index={s.safeIdx()}
            playing={s.rad().play}
            onToggle={() => s.setRad((r) => ({ ...r, preload: true, play: !r.play }))}
            onSeek={(idx) => s.setRad((r) => ({ ...r, preload: true, play: false, idx }))}
          />
        </Show>
        <RadarMapLegend
          mode={s.mode()}
          hasRadarFrames={s.frames().length > 0}
          winterMap={s.winterMap()}
          bandView={s.bandView()}
          timeZone={props.location.timezone}
        />
      </div>

      <Show when={s.mode() === "radar" && (props.convective?.localStormReports.length ?? 0) > 0}>
        <StormReportsList
          reports={props.convective!.localStormReports}
          timeZone={props.location.timezone}
        />
      </Show>
    </section>
  );
}

function RadarPlayback(props: {
  readonly frames: readonly NexradFrame[];
  readonly index: number;
  readonly playing: boolean;
  readonly onToggle: () => void;
  readonly onSeek: (idx: number) => void;
}) {
  return (
    <div class="flex items-center gap-3">
      <button
        type="button"
        onClick={() => props.onToggle()}
        class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-surface-calm px-4 py-2 text-xs font-medium text-text transition hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[36px] sm:py-1.5"
      >
        <Show when={props.playing} fallback={<Play class="h-3.5 w-3.5 text-accent-bright" />}>
          <Pause class="h-3.5 w-3.5 text-accent-bright" />
        </Show>
        {props.playing ? "Pause" : "Play"}
      </button>
      <input
        type="range"
        min={0}
        max={props.frames.length - 1}
        value={props.index}
        onInput={(e) => props.onSeek(Number(e.currentTarget.value))}
        aria-label="Radar frame timeline"
        class="h-11 flex-1 cursor-pointer accent-teal sm:h-9"
      />
      <span class="num w-12 shrink-0 text-right text-xs font-semibold text-teal-bright">
        {props.frames[props.index]?.label ?? "Live"}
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
