import { createEffect, createSignal, For, lazy, Loading, Show } from "solid-js";
import { Pause, Play, Radar } from "@/components/ui/Icons";
import { Badge, Skeleton } from "@/components/ui/Primitives";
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
  const spcCategory = () => {
    const raw = props.convective?.spcDay1Category?.trim();
    return raw && raw.toUpperCase() !== "NONE" ? raw : null;
  };
  const reportCount = () => props.convective?.localStormReports.length ?? 0;

  return (
    <section class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-start gap-2">
          <Radar class="mt-1 h-4 w-4 shrink-0 text-teal-bright" />
          <div>
            <h2 class="font-display text-lg font-semibold tracking-tight text-text">
              {props.location.nexradSite} Radar
            </h2>
            <Show when={spcCategory() || reportCount() > 0}>
              <p class="text-xs text-muted">
                <Show when={spcCategory()}>
                  {(cat) => (
                    <>
                      SPC Day 1: <strong class="num font-semibold text-text">{cat()}</strong>
                    </>
                  )}
                </Show>
                <Show when={spcCategory() && reportCount() > 0}> · </Show>
                <Show when={reportCount() > 0}>
                  <span class="num">
                    {reportCount()} storm {reportCount() === 1 ? "report" : "reports"} (24h)
                  </span>
                </Show>
              </p>
            </Show>
          </div>
        </div>

        <Show when={spcCategory() || props.alerts.length > 0}>
          <div class="scroll-strip flex items-center gap-1.5 text-xs">
            <LayerToggle
              active={showRadar()}
              label="Radar"
              onClick={() => setShowRadar((v) => !v)}
            />
            <Show when={spcCategory()}>
              <LayerToggle
                active={showSpc()}
                label="SPC Day 1"
                onClick={() => setShowSpc((v) => !v)}
              />
            </Show>
            <Show when={props.alerts.length > 0}>
              <LayerToggle
                active={showAlerts()}
                label={`Alerts (${props.alerts.length})`}
                onClick={() => setShowAlerts((v) => !v)}
              />
            </Show>
          </div>
        </Show>
      </div>

      <div class="-mx-4 overflow-hidden sm:mx-0 sm:rounded-2xl">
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
        <div class="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-surface-calm px-4 py-2 text-xs font-medium text-text transition hover:bg-surface-elevated sm:min-h-[36px] sm:py-1.5"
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
            class="h-11 flex-1 cursor-pointer accent-teal sm:h-9"
          />
          <Badge tone="teal" class="num w-14 justify-center">
            {activeFrame()?.label ?? "Live"}
          </Badge>
        </div>
      </Show>

      <Show when={props.convective && props.convective.localStormReports.length > 0}>
        <div class="border-t border-border/60 pt-4">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Storm Reports (24h)
          </div>
          <ul class="mt-2 max-h-40 divide-y divide-border/50 overflow-y-auto text-xs text-text-secondary">
            <For each={props.convective!.localStormReports.slice(0, 8)}>
              {(r) => (
                <li class="flex items-baseline justify-between gap-2 py-2">
                  <span class="truncate">
                    <strong class="text-amber-bright">{r.type}</strong>
                    {r.magnitude ? ` (${r.magnitude})` : ""} — {r.location}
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
      onClick={() => props.onClick()}
      class={`min-h-[44px] shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 font-medium transition-colors sm:min-h-[32px] sm:px-3 sm:py-1 ${
        props.active
          ? "bg-teal-soft text-teal-bright"
          : "bg-surface-calm text-muted hover:text-text"
      }`}
    >
      {props.label}
    </button>
  );
}
