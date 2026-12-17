import { createMemo, For, Show } from "solid-js";
import { Wind } from "@/components/ui/Icons";
import { Badge, Skeleton } from "@/components/ui/Primitives";
import type { MetroStation } from "@/lib/config/locations";
import { formatClockTime, isTimestampStale } from "@/lib/types/dashboard";
import type { StationObservation } from "@/services/metro-spread";

interface MetroStripProps {
  readonly observations: readonly StationObservation[];
  readonly stations?: readonly MetroStation[];
  readonly timeZone?: string;
  readonly loading: boolean;
}

function degToCompass(deg: number | null): string | null {
  if (deg === null || Number.isNaN(deg)) return null;
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const norm = ((deg % 360) + 360) % 360;
  return dirs[Math.round(norm / 45) % 8] ?? null;
}

function formatStationWind(obs: StationObservation): string {
  if (obs.windMph === null) return "—";
  const speed = Math.round(obs.windMph);
  if (speed === 0) return "Calm";
  const gust =
    obs.windGustMph !== null && obs.windGustMph > obs.windMph + 3
      ? ` · G${Math.round(obs.windGustMph)}`
      : "";
  const dir = degToCompass(obs.windDirDeg);
  return dir ? `${dir} ${speed} mph${gust}` : `${speed} mph${gust}`;
}

export function MetroStrip(props: MetroStripProps) {
  const stationNameById = createMemo(() => {
    const map = new Map<string, string>();
    for (const st of props.stations ?? []) {
      const name = st.name.trim();
      const id = st.id.trim().toUpperCase();
      if (name && name.toUpperCase() !== id) {
        map.set(id, name);
      }
    }
    return map;
  });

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
        <h2 class="font-display text-lg font-semibold tracking-tight text-text">
          Nearby Stations
        </h2>

        <Show
          when={props.observations.length > 0}
          fallback={<p class="mt-3 text-xs text-muted">Station observations unavailable.</p>}
        >
          <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <For each={props.observations}>
              {(obs) => {
                const isPrimary = () => obs.role === "primary";
                const hasMetrics = () => obs.status !== "degraded" && obs.windMph !== null;
                const desc = () =>
                  obs.textDescription && obs.textDescription !== "—" ? obs.textDescription : null;
                const staleTime = () =>
                  isTimestampStale(obs.observedAt)
                    ? formatClockTime(obs.observedAt, props.timeZone)
                    : null;
                const humanName = () => {
                  const rawObsName = obs.stationName?.trim() ?? "";
                  const stationKey = obs.stationId.trim().toUpperCase();
                  return rawObsName && rawObsName.toUpperCase() !== stationKey
                    ? rawObsName
                    : (stationNameById().get(stationKey) ?? null);
                };

                return (
                  <div
                    class={`rounded-2xl p-3.5 transition-colors ${
                      isPrimary() ? "bg-accent-soft/55" : "tonal-tile"
                    }`}
                  >
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5">
                          <Show
                            when={humanName()}
                            fallback={
                              <span class="num font-mono text-sm font-semibold text-text">
                                {obs.stationId}
                              </span>
                            }
                          >
                            {(name) => (
                              <span
                                class="truncate text-sm font-semibold text-text"
                                title={name()}
                              >
                                {name()}
                              </span>
                            )}
                          </Show>
                          <Show when={obs.status === "degraded"}>
                            <Badge tone="amber" class="shrink-0">
                              Offline
                            </Badge>
                          </Show>
                        </div>
                        <Show when={humanName()}>
                          <p class="num mt-0.5 font-mono text-[11px] text-muted">
                            {obs.stationId}
                          </p>
                        </Show>
                      </div>

                      <div class="num shrink-0 text-right">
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

                    <Show when={hasMetrics()}>
                      <div class="num mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-[11px] text-text-secondary">
                        <span class="inline-flex items-center gap-1">
                          <Wind class="h-3 w-3 text-accent-bright" />
                          {formatStationWind(obs)}
                        </span>
                      </div>
                    </Show>

                    <Show when={desc() || staleTime()}>
                      <div class="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-muted">
                        <span class="truncate">{desc() ?? ""}</span>
                        <Show when={staleTime()}>
                          {(t) => <span class="num shrink-0">{t()}</span>}
                        </Show>
                      </div>
                    </Show>
                  </div>
                );
              }}
            </For>
          </div>
        </Show>
      </section>
    </Show>
  );
}
