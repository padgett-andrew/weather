import { createEffect, createSignal, For, Loading, lazy, Show } from "solid-js";
import { AlertTriangle, Crosshair, Pause, Play, Radar } from "@/components/ui/Icons";
import { Skeleton } from "@/components/ui/Primitives";
import type { LocationConfig } from "@/lib/config/locations";
import type { ConvectiveApiResponse } from "@/lib/types/dashboard";
import type { ActiveAlert } from "@/lib/types/weather";
import {
  formatLsrLocation,
  formatLsrMagnitude,
  formatLsrType,
  formatSpcCategory,
  hasSpcOutlookPolygons,
} from "@/services/domain/convective-format";

const RadarMapInner = lazy(() => import("./RadarMapInner"));

interface RadarMapProps {
  readonly location: LocationConfig;
  readonly convective: ConvectiveApiResponse | null;
  readonly alerts: readonly ActiveAlert[];
  readonly visible?: boolean;
}

const DBZ_LEGEND_STEPS: readonly { readonly label: string; readonly swatch: string }[] = [
  { label: "Light", swatch: "bg-teal" },
  { label: "Mod", swatch: "bg-sage" },
  { label: "Heavy", swatch: "bg-amber" },
  { label: "Severe", swatch: "bg-rose" },
  { label: "Hail", swatch: "bg-violet" },
];

function detectCoarsePointer(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(pointer: coarse)").matches;
}

export function RadarMap(props: RadarMapProps) {
  const frames = () => props.convective?.nexradFrames ?? [];
  const [frameIdx, setFrameIdx] = createSignal(10);
  const [playing, setPlaying] = createSignal(false);
  const [preloadAdjacent, setPreloadAdjacent] = createSignal(false);
  const [showRadar, setShowRadar] = createSignal(true);
  const [showSpc, setShowSpc] = createSignal(true);
  const [showAlerts, setShowAlerts] = createSignal(true);
  const [recenterSeq, setRecenterSeq] = createSignal(0);
  const [tileDegraded, setTileDegraded] = createSignal(false);
  const [panUnlocked, setPanUnlocked] = createSignal(false);
  const isTouchDevice = detectCoarsePointer();

  createEffect(
    () => props.visible,
    (vis) => {
      if (vis === false) setPlaying(false);
    }
  );

  createEffect(
    () => ({ isPlaying: playing(), len: frames().length }),
    ({ isPlaying, len }) => {
      if (!isPlaying || len === 0) return;
      const id = window.setInterval(() => {
        setFrameIdx((prev) => (prev + 1) % len);
      }, 650);
      return () => window.clearInterval(id);
    }
  );

  const safeIdx = () => (frames().length > 0 ? Math.min(frameIdx(), frames().length - 1) : 0);
  const activeFrame = () => frames()[safeIdx()];
  const spcLabel = () => formatSpcCategory(props.convective?.spcDay1Category);
  const hasSpcPolygons = () => hasSpcOutlookPolygons(props.convective?.spcDay1GeoJson);
  const polygonAlertCount = () => props.alerts.filter((a) => Boolean(a.geometry)).length;
  const hasZoneOnlyAlerts = () => props.alerts.length > 0 && polygonAlertCount() === 0;
  const hasExtraLayers = () => hasSpcPolygons() || polygonAlertCount() > 0;

  return (
    <section class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-start gap-2">
          <Radar class="mt-1 h-4 w-4 shrink-0 text-teal-bright" />
          <div>
            <h2 class="font-display text-lg font-semibold tracking-tight text-text">Radar</h2>
            <Show when={spcLabel()}>
              {(label) => (
                <p class="text-xs text-muted">
                  Storm Outlook: <strong class="font-semibold text-text">{label()}</strong>
                </p>
              )}
            </Show>
            <Show when={hasZoneOnlyAlerts()}>
              <p class="text-xs text-muted">
                Active alerts cover county/zone areas (no radar polygon).
              </p>
            </Show>
          </div>
        </div>

        <Show when={hasExtraLayers()}>
          <div class="scroll-strip flex items-center gap-1.5 text-xs">
            <LayerToggle
              active={showRadar()}
              label="Radar"
              onClick={() => setShowRadar((v) => !v)}
            />
            <Show when={hasSpcPolygons()}>
              <LayerToggle
                active={showSpc()}
                label="Outlook"
                onClick={() => setShowSpc((v) => !v)}
              />
            </Show>
            <Show when={polygonAlertCount() > 0}>
              <LayerToggle
                active={showAlerts()}
                label={`Alerts (${polygonAlertCount()})`}
                onClick={() => setShowAlerts((v) => !v)}
              />
            </Show>
          </div>
        </Show>
      </div>

      <Show when={tileDegraded() && showRadar()}>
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
            frames={frames()}
            activeFrameIndex={safeIdx()}
            preloadAdjacent={preloadAdjacent()}
            showRadar={showRadar()}
            showSpc={hasSpcPolygons() && showSpc()}
            showAlerts={polygonAlertCount() > 0 && showAlerts()}
            spcDay1GeoJson={props.convective?.spcDay1GeoJson ?? null}
            alerts={props.alerts}
            localStormReports={props.convective?.localStormReports ?? []}
            recenterSeq={recenterSeq()}
            panUnlocked={panUnlocked()}
            isTouchDevice={isTouchDevice}
            visible={props.visible}
            onTileErrorChange={setTileDegraded}
          />
        </Loading>

        <div class="pointer-events-none absolute right-2.5 top-2.5 z-[400] flex items-center gap-1.5">
          <Show when={isTouchDevice}>
            <button
              type="button"
              aria-pressed={panUnlocked() ? "true" : "false"}
              onClick={() => setPanUnlocked((v) => !v)}
              class="pointer-events-auto inline-flex min-h-[44px] cursor-pointer items-center rounded-full bg-surface-elevated/90 px-3 text-xs font-medium text-text shadow-xs backdrop-blur-sm transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[34px]"
            >
              {panUnlocked() ? "Lock scroll" : "Pan map"}
            </button>
          </Show>
          <button
            type="button"
            onClick={() => setRecenterSeq((n) => n + 1)}
            aria-label="Recenter radar map"
            title="Recenter map"
            class="pointer-events-auto inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-surface-elevated/90 text-text shadow-xs backdrop-blur-sm transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:h-9 sm:w-9"
          >
            <Crosshair class="h-4 w-4" />
          </button>
        </div>
      </div>

      <Show when={frames().length > 0}>
        <div class="space-y-2.5">
          <div class="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setPreloadAdjacent(true);
                setPlaying((p) => !p);
              }}
              class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-surface-calm px-4 py-2 text-xs font-medium text-text transition hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[36px] sm:py-1.5"
            >
              <Show
                when={playing()}
                fallback={
                  <>
                    <Play class="h-3.5 w-3.5 text-accent-bright" /> Play
                  </>
                }
              >
                <Pause class="h-3.5 w-3.5 text-accent-bright" /> Pause
              </Show>
            </button>
            <input
              type="range"
              min={0}
              max={frames().length - 1}
              value={safeIdx()}
              onInput={(e) => {
                setPreloadAdjacent(true);
                setPlaying(false);
                setFrameIdx(Number(e.currentTarget.value));
              }}
              aria-label="Radar frame timeline"
              class="h-11 flex-1 cursor-pointer accent-teal sm:h-9"
            />
            <span class="num w-12 shrink-0 text-right text-xs font-semibold text-teal-bright">
              {activeFrame()?.label ?? "Live"}
            </span>
          </div>

          <div
            aria-label="Radar reflectivity scale"
            class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted"
          >
            <div class="flex items-center gap-2.5">
              <For each={DBZ_LEGEND_STEPS}>
                {(step) => (
                  <span class="inline-flex items-center gap-1">
                    <span class={["h-2 w-3 rounded-xs", step.swatch]} aria-hidden="true" />
                    <span>{step.label}</span>
                  </span>
                )}
              </For>
            </div>
            <span class="num text-[11px] text-muted">20–65+ dBZ</span>
          </div>
        </div>
      </Show>

      <Show when={props.convective && props.convective.localStormReports.length > 0}>
        <div class="border-t border-border/60 pt-4">
          <div class="text-xs font-medium text-muted">Storm reports · Last 24h</div>
          <ul class="mt-2 max-h-40 divide-y divide-border/50 overflow-y-auto text-xs text-text-secondary">
            <For each={props.convective!.localStormReports.slice(0, 8)}>
              {(r) => (
                <li class="flex items-baseline justify-between gap-2 py-2">
                  <span class="truncate">
                    <strong class="text-amber-bright">{formatLsrType(r.type)}</strong>
                    {r.magnitude ? ` (${formatLsrMagnitude(r.magnitude)})` : ""} ·{" "}
                    {formatLsrLocation(r.location)}
                  </span>
                  <span class="num shrink-0 text-[11px] text-muted">
                    {formatLsrTime(r.validAt, props.location.timezone)}
                  </span>
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>
    </section>
  );
}

function formatLsrTime(iso: string | null, timeZone: string): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    }).format(new Date(ms));
  } catch {
    return iso;
  }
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
