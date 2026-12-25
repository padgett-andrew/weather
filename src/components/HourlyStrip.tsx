import { createMemo, For, Show } from "solid-js";
import { Droplets, Snowflake } from "@/components/ui/Icons";
import type { HourlyForecastPoint } from "@/lib/types/weather";
import { formatTemp, useTempUnit } from "@/lib/units-preference";
import { formatHourTick } from "@/services/domain/forecast-utils";
import { findCurrentHourIndex } from "@/services/domain/time-window";
import { WeatherIcon } from "./WeatherIcon";

interface HourlyStripProps {
  readonly hourly: readonly HourlyForecastPoint[];
  readonly timezone?: string;
  readonly now?: Date;
}

/**
 * Compact, scannable 12-hour forecast strip displayed in the Today hero so
 * hour-by-hour sky, temperature, and precipitation progression is immediately
 * visible on first fold.
 */
export function HourlyStrip(props: HourlyStripProps) {
  const tempUnit = useTempUnit();

  const nextHours = createMemo(() => {
    if (props.hourly.length === 0) return [];
    const startIdx = findCurrentHourIndex(
      props.hourly.map((h) => h.validTime),
      { timezone: props.timezone, now: props.now }
    );
    return props.hourly.slice(startIdx, startIdx + 12);
  });

  return (
    <Show when={nextHours().length > 0}>
      <div
        role="region"
        tabindex={0}
        aria-label="Next 12 hours forecast"
        class="scroll-strip flex items-stretch gap-1.5 overflow-x-auto py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:grid sm:grid-cols-12 sm:gap-1"
      >
        <For each={nextHours()}>
          {(pt, idx) => {
            const isNow = () => idx() === 0;
            const hasSnow = () => (pt.snowfallIn ?? 0) >= 0.05;
            const showPrecip = () => hasSnow() || (pt.precipProbPct ?? 0) >= 15;
            return (
              <div
                class={[
                  "flex min-w-[60px] shrink-0 flex-col items-center justify-between gap-1.5 rounded-[var(--pd-radius-tile)] px-2 py-2.5 text-center sm:min-w-0",
                  isNow() ? "bg-accent-soft/70" : "bg-surface-calm/75",
                ]}
              >
                <span
                  class={[
                    "num text-[11px] font-medium",
                    isNow() ? "text-accent-bright" : "text-muted",
                  ]}
                >
                  {isNow() ? "Now" : formatHourTick(pt.validTime, false)}
                </span>
                <WeatherIcon code={pt.weatherCode} isDay={pt.isDay} class="h-7 w-7" />
                <span class="num text-xs font-semibold text-text">
                  {formatTemp(pt.tempF, tempUnit.unit())}
                </span>
                <div class="num flex h-3.5 items-center justify-center gap-0.5 text-[11px]">
                  <Show when={showPrecip()}>
                    <Show
                      when={hasSnow()}
                      fallback={
                        <>
                          <Droplets class="h-2.5 w-2.5 text-accent-bright" />
                          <span class="text-accent-bright">{pt.precipProbPct}%</span>
                        </>
                      }
                    >
                      <Snowflake class="h-2.5 w-2.5 text-teal-bright" />
                      <span class="text-teal-bright">
                        {pt.precipProbPct !== null ? `${pt.precipProbPct}%` : "Snow"}
                      </span>
                    </Show>
                  </Show>
                </div>
              </div>
            );
          }}
        </For>
      </div>
    </Show>
  );
}
