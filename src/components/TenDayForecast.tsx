import { createMemo, createSignal, For, Show } from "solid-js";
import { CalendarDays, Droplets } from "@/components/ui/Icons";
import { Skeleton } from "@/components/ui/Primitives";
import type { ForecastApiResponse } from "@/lib/types/dashboard";
import {
  computeCurrentTempDotPct,
  computeThermalBarGeometry,
  computeThermalBounds,
  formatDayLabel,
} from "@/services/forecast-utils";
import { describeWmoCode } from "@/services/wmo-codes";
import { ForecastGraphs } from "./ForecastGraphs";
import { WeatherIcon } from "./WeatherIcon";

interface TenDayForecastProps {
  readonly forecast: ForecastApiResponse | null;
  readonly currentTempF: number | null;
  readonly loading: boolean;
}

export function TenDayForecast(props: TenDayForecastProps) {
  const [selectedIndex, setSelectedIndex] = createSignal(0);

  const daily = () => props.forecast?.daily ?? [];
  const hourly = () => props.forecast?.hourly ?? [];

  const bounds = createMemo(() => computeThermalBounds(daily()));
  const currentDotPct = createMemo(() => computeCurrentTempDotPct(props.currentTempF, bounds()));

  const safeIndex = () => (daily().length > 0 ? Math.min(selectedIndex(), daily().length - 1) : 0);
  const selectedDay = () => daily()[safeIndex()] ?? null;

  return (
    <Show
      when={!(props.loading && !props.forecast)}
      fallback={
        <section
          role="status"
          aria-label="Loading 10-day forecast"
          class="border-t border-border/60 pt-7 sm:pt-8"
        >
          <Skeleton class="h-6 w-40 rounded-lg" />
          <div class="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
            <div class="space-y-2 lg:col-span-5">
              <For each={[0, 1, 2, 3, 4, 5, 6]}>
                {() => <Skeleton class="h-12 w-full rounded-xl" />}
              </For>
            </div>
            <div class="space-y-4 lg:col-span-7">
              <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <For each={[0, 1, 2, 3]}>
                  {() => <Skeleton class="h-16 w-full rounded-[14px]" />}
                </For>
              </div>
              <Skeleton class="h-60 w-full rounded-2xl" />
            </div>
          </div>
        </section>
      }
    >
      <section aria-label="10-Day Forecast" class="border-t border-border/60 pt-7 sm:pt-8">
        <div class="flex items-center gap-2">
          <CalendarDays class="h-4 w-4 shrink-0 text-accent-bright" />
          <h2 class="font-display text-lg font-semibold tracking-tight text-text">
            10-Day Forecast
          </h2>
        </div>

        <Show
          when={daily().length > 0}
          fallback={
            <div class="tonal-tile mt-4 p-6 text-center text-xs text-muted">
              Forecast unavailable.
            </div>
          }
        >
          <div class="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
            <div
              class="divide-y divide-border/50 lg:col-span-5"
              role="listbox"
              aria-label="Daily forecast rows"
            >
              <For each={daily()}>
                {(day, idx) => {
                  const isSelected = () => idx() === safeIndex();
                  const label = () => formatDayLabel(day.date, idx());
                  const cond = () => describeWmoCode(day.weatherCode, true);
                  const bar = () => computeThermalBarGeometry(day.tempMinF, day.tempMaxF, bounds());
                  const showPrecipBadge = () =>
                    day.precipProbMaxPct !== null && day.precipProbMaxPct >= 15;
                  const hasSnow = () => (day.snowfallSumIn ?? 0) >= 0.1;

                  return (
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected() ? "true" : "false"}
                      onClick={() => setSelectedIndex(idx())}
                      class={`group flex min-h-[48px] w-full cursor-pointer items-center gap-2.5 px-2.5 py-2.5 text-left transition-colors ${
                        isSelected()
                          ? "rounded-xl bg-accent-soft/65"
                          : "hover:rounded-xl hover:bg-surface-calm/70"
                      }`}
                    >
                      <div class="w-14 shrink-0">
                        <div
                          class={`text-xs font-semibold ${
                            idx() === 0 ? "text-accent-bright" : "text-text"
                          }`}
                        >
                          {label().weekday}
                        </div>
                        <div class="num text-[11px] text-muted">{label().monthDay}</div>
                      </div>

                      <div class="flex min-w-0 flex-1 items-center gap-2">
                        <WeatherIcon code={day.weatherCode} class="h-4 w-4" />
                        <div class="min-w-0">
                          <div class="truncate text-xs text-text-secondary">{cond().shortLabel}</div>
                          <Show when={showPrecipBadge()}>
                            <div class="num flex items-center gap-1 text-[11px]">
                              <Droplets class="h-2.5 w-2.5 text-accent-bright" />
                              <span class={hasSnow() ? "text-teal-bright" : "text-accent-bright"}>
                                {day.precipProbMaxPct}%
                                {hasSnow() && day.snowfallSumIn !== null
                                  ? ` · ${day.snowfallSumIn.toFixed(1)}"`
                                  : (day.precipSumIn ?? 0) >= 0.05 && day.precipSumIn !== null
                                    ? ` · ${day.precipSumIn.toFixed(2)}"`
                                    : ""}
                              </span>
                            </div>
                          </Show>
                        </div>
                      </div>

                      <div class="num flex w-36 shrink-0 items-center gap-2 sm:w-44">
                        <span class="w-8 text-right text-xs text-muted">
                          {day.tempMinF !== null ? `${Math.round(day.tempMinF)}°` : "—"}
                        </span>
                        <div class="relative h-1.5 flex-1 overflow-visible rounded-full bg-surface-elevated">
                          <Show when={bar()}>
                            {(b) => (
                              <div
                                class="absolute bottom-0 top-0 rounded-full"
                                style={{
                                  left: `${b().leftPct}%`,
                                  width: `${b().widthPct}%`,
                                  background: b().gradientCss,
                                }}
                              />
                            )}
                          </Show>
                          <Show when={idx() === 0 && currentDotPct() !== null}>
                            <span
                              title={`Current: ${Math.round(props.currentTempF ?? 0)}°F`}
                              class="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-text shadow-xs"
                              style={{ left: `${currentDotPct()}%` }}
                            />
                          </Show>
                        </div>
                        <span class="w-8 text-xs font-semibold text-text">
                          {day.tempMaxF !== null ? `${Math.round(day.tempMaxF)}°` : "—"}
                        </span>
                      </div>
                    </button>
                  );
                }}
              </For>
            </div>

            <div class="lg:col-span-7">
              <ForecastGraphs
                selectedDay={selectedDay()}
                selectedDayIndex={safeIndex()}
                hourly={hourly()}
                timezone={props.forecast?.timezone}
              />
            </div>
          </div>
        </Show>
      </section>
    </Show>
  );
}
