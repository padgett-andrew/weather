import { For, Show } from "solid-js";
import { Gauge, Wind } from "@/components/ui/Icons";
import { Badge, Skeleton } from "@/components/ui/Primitives";
import { formatClockTime } from "@/lib/types/dashboard";
import type { MetroSpreadSummary, StationObservation } from "@/services/metro-spread";

interface MetroStripProps {
  readonly locationName?: string;
  readonly observations: readonly StationObservation[];
  readonly spread: MetroSpreadSummary | null;
  readonly loading: boolean;
}

function degToCompass(deg: number | null): string {
  if (deg === null) return "—";
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(deg / 45) % 8] ?? "—";
}

export function MetroStrip(props: MetroStripProps) {
  return (
    <Show
      when={!(props.loading && props.observations.length === 0)}
      fallback={
        <section
          role="status"
          aria-label="Loading local METAR station network"
          class="space-y-4 border-t border-border/60 pt-7 sm:pt-8"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="space-y-1.5">
              <Skeleton class="h-6 w-48 rounded-lg" />
              <Skeleton variant="text" class="w-60 max-w-full" />
            </div>
            <div class="flex items-center gap-2">
              <Skeleton class="h-6 w-24 rounded-full" />
              <Skeleton class="h-6 w-20 rounded-full" />
            </div>
          </div>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <For each={[0, 1, 2, 3]}>
              {() => <Skeleton class="h-28 w-full rounded-2xl" />}
            </For>
          </div>
        </section>
      }
    >
      <section aria-label="Local METAR Station Network" class="border-t border-border/60 pt-7 sm:pt-8">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-display text-lg font-semibold tracking-tight text-text">
              {props.locationName ?? "Twin Cities"} METAR Network
            </h2>
            <p class="text-xs text-muted">
              Live airport surface observations &amp; local microclimate spread
            </p>
          </div>

          <Show when={props.spread}>
            {(s) => (
              <div class="num flex flex-wrap items-center gap-2 text-xs">
                <Badge tone="accent">
                  Metro ΔT {s().tempSpreadF !== null ? `${s().tempSpreadF}°F` : "—"}
                  {s().tempMinF !== null && s().tempMaxF !== null
                    ? ` (${s().tempMinF}–${s().tempMaxF}°)`
                    : ""}
                </Badge>
                <Show when={s().maxGustMph !== null}>
                  <Badge tone="amber">Peak gust {s().maxGustMph} mph</Badge>
                </Show>
                <Badge tone="neutral">
                  {s().reportingStations}/{s().totalStations} online
                </Badge>
              </div>
            )}
          </Show>
        </div>

        <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <For each={props.observations}>
            {(obs) => {
              const isPrimary = obs.role === "primary";
              return (
                <div
                  class={`rounded-2xl p-3.5 transition-colors ${
                    isPrimary ? "bg-accent-soft/55" : "tonal-tile"
                  }`}
                >
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                      <div class="flex items-center gap-1.5">
                        <span class="num font-mono text-sm font-semibold text-text">
                          {obs.stationId}
                        </span>
                        <Show when={isPrimary}>
                          <Badge tone="accent">Primary</Badge>
                        </Show>
                        <Show when={obs.status === "degraded"}>
                          <Badge tone="amber">Degraded</Badge>
                        </Show>
                      </div>
                      <Show
                        when={
                          obs.stationName &&
                          obs.stationName.trim().toUpperCase() !== obs.stationId.trim().toUpperCase()
                        }
                      >
                        <p class="mt-0.5 truncate text-[11px] text-muted">{obs.stationName}</p>
                      </Show>
                    </div>

                    <div class="num text-right">
                      <div class="font-display text-2xl font-semibold leading-none text-text">
                        {obs.tempF !== null ? `${Math.round(obs.tempF)}°` : "—"}
                      </div>
                      <div class="mt-1 text-[11px] text-muted">
                        DP {obs.dewpointF !== null ? `${Math.round(obs.dewpointF)}°` : "—"}
                      </div>
                    </div>
                  </div>

                  <div class="num mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-[11px] text-text-secondary">
                    <span class="inline-flex items-center gap-1">
                      <Wind class="h-3 w-3 text-accent-bright" />
                      {obs.windMph !== null
                        ? `${degToCompass(obs.windDirDeg)} ${Math.round(obs.windMph)}${
                            obs.windGustMph !== null ? `G${Math.round(obs.windGustMph)}` : ""
                          } mph`
                        : "Calm"}
                    </span>
                    <span class="inline-flex items-center gap-1 text-muted">
                      <Gauge class="h-3 w-3" />
                      {obs.pressureHpa !== null ? `${obs.pressureHpa} hPa` : "—"}
                    </span>
                  </div>

                  <div class="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-muted">
                    <span class="truncate">{obs.textDescription}</span>
                    <span class="num shrink-0">{formatClockTime(obs.observedAt)}</span>
                  </div>
                </div>
              );
            }}
          </For>
        </div>
      </section>
    </Show>
  );
}
