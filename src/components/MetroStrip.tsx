import { For, Show } from "solid-js";
import { Gauge, Wind } from "@/components/ui/Icons";
import { Badge, Skeleton } from "@/components/ui/Primitives";
import { formatClockTime, isTimestampStale } from "@/lib/types/dashboard";
import type { MetroSpreadSummary, StationObservation } from "@/services/metro-spread";

interface MetroStripProps {
  readonly observations: readonly StationObservation[];
  readonly spread: MetroSpreadSummary | null;
  readonly timeZone?: string;
  readonly loading: boolean;
}

function degToCompass(deg: number | null): string {
  if (deg === null) return "—";
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(deg / 45) % 8] ?? "—";
}

function formatStationWind(obs: StationObservation): string {
  if (obs.windMph === null) return "—";
  const speed = Math.round(obs.windMph);
  if (speed === 0) return "Calm";
  const gust =
    obs.windGustMph !== null && obs.windGustMph > obs.windMph + 3
      ? ` · G${Math.round(obs.windGustMph)}`
      : "";
  return `${degToCompass(obs.windDirDeg)} ${speed} mph${gust}`;
}

export function MetroStrip(props: MetroStripProps) {
  return (
    <Show
      when={!(props.loading && props.observations.length === 0)}
      fallback={
        <section
          role="status"
          aria-label="Loading nearby stations"
          class="space-y-4 border-t border-border/60 pt-7 sm:pt-8"
        >
          <Skeleton class="h-6 w-40 rounded-lg" />
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <For each={[0, 1, 2, 3]}>
              {() => <Skeleton class="h-28 w-full rounded-2xl" />}
            </For>
          </div>
        </section>
      }
    >
      <section aria-label="Nearby Stations" class="border-t border-border/60 pt-7 sm:pt-8">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-display text-lg font-semibold tracking-tight text-text">
            Nearby Stations
          </h2>

          <Show when={props.spread}>
            {(s) => {
              const showSpread = () =>
                s().tempSpreadF !== null &&
                s().tempSpreadF! >= 3 &&
                s().tempMinF !== null &&
                s().tempMaxF !== null;
              const offlineCount = () => Math.max(0, s().totalStations - s().reportingStations);
              return (
                <Show when={showSpread() || offlineCount() > 0}>
                  <div class="num flex flex-wrap items-center gap-2 text-xs">
                    <Show when={showSpread()}>
                      <Badge tone="accent">
                        {Math.round(s().tempMinF!)}°–{Math.round(s().tempMaxF!)}° spread
                      </Badge>
                    </Show>
                    <Show when={offlineCount() > 0}>
                      <Badge tone="amber">{offlineCount()} offline</Badge>
                    </Show>
                  </div>
                </Show>
              );
            }}
          </Show>
        </div>

        <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <For each={props.observations}>
            {(obs) => {
              const isPrimary = obs.role === "primary";
              const hasMetrics = obs.status !== "degraded" && (obs.windMph !== null || obs.pressureHpa !== null);
              const desc = obs.textDescription && obs.textDescription !== "—" ? obs.textDescription : null;
              const staleTime = isTimestampStale(obs.observedAt)
                ? formatClockTime(obs.observedAt, props.timeZone)
                : null;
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
                        <Show when={obs.status === "degraded"}>
                          <Badge tone="amber">Offline</Badge>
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
                      <Show when={obs.dewpointF !== null}>
                        <div class="mt-1 text-[11px] text-muted">
                          Dew {Math.round(obs.dewpointF!)}°
                        </div>
                      </Show>
                    </div>
                  </div>

                  <Show when={hasMetrics}>
                    <div class="num mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-[11px] text-text-secondary">
                      <span class="inline-flex items-center gap-1">
                        <Wind class="h-3 w-3 text-accent-bright" />
                        {formatStationWind(obs)}
                      </span>
                      <Show when={obs.pressureHpa !== null}>
                        <span class="inline-flex items-center gap-1 text-muted">
                          <Gauge class="h-3 w-3" />
                          {obs.pressureHpa} hPa
                        </span>
                      </Show>
                    </div>
                  </Show>

                  <Show when={desc || staleTime}>
                    <div class="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-muted">
                      <span class="truncate">{desc ?? ""}</span>
                      <Show when={staleTime}>
                        {(t) => <span class="num shrink-0">{t()}</span>}
                      </Show>
                    </div>
                  </Show>
                </div>
              );
            }}
          </For>
        </div>
      </section>
    </Show>
  );
}
