import { createEffect, createSignal, For, lazy, Loading, Show } from "solid-js";
import { Pause, Play, Radar } from "@/components/ui/Icons";
import { Badge } from "@/components/ui/Primitives";
import type { LocationConfig } from "@/lib/config/locations";
import type { ConvectiveApiResponse } from "@/lib/types/dashboard";
import type { ActiveAlert } from "@/providers/nws/client";

const RadarMapInner = lazy(() => import("./RadarMapInner"));

interface RadarMapProps {
  readonly location: LocationConfig;
  readonly convective: ConvectiveApiResponse | null;
  readonly alerts: readonly ActiveAlert[];
}

export function RadarMap(props: RadarMapProps) {
  const frames = () => props.convective?.nexradFrames ?? [];
  const [frameIdx, setFrameIdx] = createSignal(10);
  const [playing, setPlaying] = createSignal(false);
  const [showRadar, setShowRadar] = createSignal(true);
  const [showSpc, setShowSpc] = createSignal(true);
  const [showAlerts, setShowAlerts] = createSignal(true);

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

  return (
    <section class="sanctuary-card p-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2">
          <Radar class="h-4 w-4 text-teal-bright" />
          <div>
            <h2 class="font-display text-base font-semibold tracking-tight text-text">
              {props.location.nexradSite} NEXRAD Radar &amp; Convective Awareness
            </h2>
            <p class="text-xs text-muted">
              IEM composite reflectivity loop · SPC Day 1:{" "}
              <strong class="num font-semibold text-text">
                {props.convective?.spcDay1Category ?? "—"}
              </strong>{" "}
              · {props.convective?.localStormReports.length ?? 0} LSRs (24h)
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5 text-xs">
          <LayerToggle
            active={showRadar()}
            label="NEXRAD"
            onClick={() => setShowRadar((v) => !v)}
          />
          <LayerToggle
            active={showSpc()}
            label="SPC Day 1"
            onClick={() => setShowSpc((v) => !v)}
          />
          <LayerToggle
            active={showAlerts()}
            label={`Alerts (${props.alerts.length})`}
            onClick={() => setShowAlerts((v) => !v)}
          />
        </div>
      </div>

      <div class="mt-4 overflow-hidden rounded-2xl border border-border">
        <Loading
          fallback={
            <div class="flex h-80 w-full items-center justify-center rounded-2xl border border-border bg-surface-calm text-xs text-muted">
              Loading NEXRAD radar...
            </div>
          }
        >
          <RadarMapInner
            location={props.location}
            frames={frames()}
            activeFrameIndex={safeIdx()}
            showRadar={showRadar()}
            showSpc={showSpc()}
            showAlerts={showAlerts()}
            spcDay1GeoJson={props.convective?.spcDay1GeoJson ?? null}
            alerts={props.alerts}
            localStormReports={props.convective?.localStormReports ?? []}
          />
        </Loading>
      </div>

      <Show when={frames().length > 0}>
        <div class="mt-3.5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-surface-elevated px-3.5 py-1.5 text-xs font-medium text-text transition hover:bg-surface-hover"
          >
            <Show
              when={playing()}
              fallback={
                <>
                  <Play class="h-3.5 w-3.5 text-accent-bright" /> Loop 50m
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
              setPlaying(false);
              setFrameIdx(Number(e.currentTarget.value));
            }}
            aria-label="Radar frame timeline"
            class="h-1.5 flex-1 cursor-pointer accent-teal"
          />
          <Badge tone="teal" class="num w-14 justify-center">
            {activeFrame()?.label ?? "Live"}
          </Badge>
        </div>
      </Show>

      <Show when={props.convective && props.convective.localStormReports.length > 0}>
        <div class="mt-4 border-t border-border pt-3.5">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Recent Local Storm Reports (24h, ~100 mi radius)
          </div>
          <ul class="mt-2 max-h-36 space-y-1.5 overflow-y-auto text-xs text-text-secondary">
            <For each={props.convective!.localStormReports.slice(0, 8)}>
              {(r) => (
                <li class="sanctuary-subcard flex items-baseline justify-between gap-2 px-3 py-1.5">
                  <span class="truncate">
                    <strong class="text-amber-bright">{r.type}</strong>
                    {r.magnitude ? ` (${r.magnitude})` : ""} — {r.location}
                  </span>
                  <span class="num shrink-0 text-[10px] text-muted">{r.validAt ?? ""}</span>
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>
    </section>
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
      onClick={() => props.onClick()}
      class={`cursor-pointer rounded-full border px-3 py-1 font-medium transition-colors ${
        props.active
          ? "border-teal/35 bg-teal-soft text-teal-bright"
          : "border-border bg-surface-calm text-muted hover:text-text"
      }`}
    >
      {props.label}
    </button>
  );
}
