import { createEffect, createMemo, createSignal, createUniqueId, For, Show } from "solid-js";
import { CalendarDays, Droplets, Snowflake } from "@/components/ui/Icons";
import { Skeleton } from "@/components/ui/Primitives";
import { Sheet } from "@/components/ui/Sheet";
import type { ForecastApiResponse } from "@/lib/types/dashboard";
import type {
  DailyForecastPoint,
  NwsGridpointDailySnow,
  NwsGridpointSnowSummary,
} from "@/lib/types/weather";
import { formatTemp, type TempUnit, useTempUnit } from "@/lib/units-preference";
import {
  computeCurrentTempDotPct,
  computeThermalBarGeometry,
  computeThermalBounds,
  formatDayLabel,
  type ThermalBounds,
} from "@/services/domain/forecast-utils";
import { findTodayDailyIndex } from "@/services/domain/time-window";
import { describeWmoCode } from "@/services/domain/wmo-codes";
import { ForecastGraphs } from "./ForecastGraphs";
import { WeatherIcon } from "./WeatherIcon";

interface TenDayForecastProps {
  readonly locationId?: string;
  readonly forecast: ForecastApiResponse | null;
  readonly nwsSnow?: NwsGridpointSnowSummary | null;
  readonly currentTempF: number | null;
  readonly now?: Date;
  readonly loading: boolean;
}

function formatSnowAmount(v: number): string {
  return Math.abs(v - Math.round(v)) < 0.05 ? `${Math.round(v)}` : v.toFixed(1);
}

function formatDaySnowText(
  day: DailyForecastPoint,
  nwsDay: NwsGridpointDailySnow | null | undefined
): string | null {
  const om = day.snowfallSumIn !== null && day.snowfallSumIn >= 0.1 ? day.snowfallSumIn : null;
  const nws =
    nwsDay?.snowIn !== null && nwsDay?.snowIn !== undefined && nwsDay.snowIn >= 0.1
      ? nwsDay.snowIn
      : null;
  if (nws !== null && om !== null) {
    const low = Math.min(nws, om);
    const high = Math.max(nws, om);
    if (high - low >= 0.8 && high >= low * 1.4) {
      return `${formatSnowAmount(low)}–${formatSnowAmount(high)}"`;
    }
    return `${formatSnowAmount(nws)}"`;
  }
  if (nws !== null) return `${formatSnowAmount(nws)}"`;
  if (om !== null) return `${formatSnowAmount(om)}"`;
  return null;
}

function formatDayRainSuffix(day: DailyForecastPoint): string {
  if ((day.precipSumIn ?? 0) >= 0.05 && day.precipSumIn !== null) {
    return ` · ${day.precipSumIn.toFixed(2)}"`;
  }
  return "";
}

function isMobileViewport(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(max-width: 1023px)").matches;
}

function ForecastDayRow(props: {
  readonly day: DailyForecastPoint;
  readonly nwsDay?: NwsGridpointDailySnow | null;
  readonly index: number;
  readonly todayIsoDate?: string;
  readonly selected: boolean;
  readonly bounds: ThermalBounds;
  readonly currentTempF: number | null;
  readonly currentDotPct: number | null;
  readonly unit: TempUnit;
  readonly onSelect: () => void;
  readonly onKeyDown: (e: KeyboardEvent) => void;
  readonly registerRef: (el: HTMLButtonElement) => void;
}) {
  const gradId = createUniqueId();
  const label = () => formatDayLabel(props.day.date, props.index, props.todayIsoDate);
  const cond = () => describeWmoCode(props.day.weatherCode, true);
  const bar = () => computeThermalBarGeometry(props.day.tempMinF, props.day.tempMaxF, props.bounds);
  const snowText = () => formatDaySnowText(props.day, props.nwsDay);
  const hasProb = () => props.day.precipProbMaxPct !== null && props.day.precipProbMaxPct >= 15;
  const showPrecipLine = () => snowText() !== null || hasProb();

  return (
    <button
      ref={(el) => props.registerRef(el)}
      type="button"
      role="option"
      tabindex={props.selected ? 0 : -1}
      aria-selected={props.selected ? "true" : "false"}
      onClick={() => props.onSelect()}
      onKeyDown={(e) => props.onKeyDown(e)}
      class={[
        "group flex min-h-[48px] w-full cursor-pointer items-center gap-2.5 px-2.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
        props.selected
          ? "rounded-xl bg-accent-soft/65"
          : "hover:rounded-xl hover:bg-surface-calm/70",
      ]}
    >
      <div class="w-14 shrink-0">
        <div
          class={["text-xs font-semibold", label().isToday ? "text-accent-bright" : "text-text"]}
        >
          {label().weekday}
        </div>
        <div class="num text-[11px] text-muted">{label().monthDay}</div>
      </div>

      <div class="flex min-w-0 flex-1 items-center gap-2">
        <WeatherIcon code={props.day.weatherCode} class="h-4 w-4" />
        <div class="min-w-0">
          <div class="truncate text-xs text-text-secondary">{cond().shortLabel}</div>
          <Show when={showPrecipLine()}>
            <div class="num flex items-center gap-1 text-[11px]">
              <Show
                when={snowText()}
                fallback={
                  <>
                    <Droplets class="h-2.5 w-2.5 shrink-0 text-accent-bright" />
                    <span class="truncate text-accent-bright">
                      {props.day.precipProbMaxPct}%{formatDayRainSuffix(props.day)}
                    </span>
                  </>
                }
              >
                {(snow) => (
                  <>
                    <Snowflake class="h-3 w-3 shrink-0 text-teal-bright" />
                    <span class="truncate text-teal-bright">
                      {hasProb() ? `${props.day.precipProbMaxPct}% · ${snow()}` : snow()}
                      <span class="sr-only"> snow</span>
                    </span>
                  </>
                )}
              </Show>
            </div>
          </Show>
        </div>
      </div>

      <div class="num flex w-36 shrink-0 items-center gap-2 sm:w-44">
        <span class="w-8 text-right text-xs text-muted">
          {formatTemp(props.day.tempMinF, props.unit)}
        </span>
        <svg
          class="h-3 flex-1 overflow-visible"
          viewBox="0 0 100 12"
          preserveAspectRatio="xMidYMid meet"
          aria-hidden="true"
        >
          <rect x="0" y="3" width="100" height="6" rx="3" fill="var(--pd-color-surface-elevated)" />
          <Show when={bar()}>
            {(b) => (
              <>
                <defs>
                  <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color={b().lowColor} />
                    <stop offset="50%" stop-color={b().midColor} />
                    <stop offset="100%" stop-color={b().highColor} />
                  </linearGradient>
                </defs>
                <rect
                  x={b().leftPct}
                  y="3"
                  width={b().widthPct}
                  height="6"
                  rx="3"
                  fill={`url(#${gradId})`}
                />
              </>
            )}
          </Show>
          <Show when={label().isToday && props.currentDotPct !== null}>
            <circle
              cx={props.currentDotPct!}
              cy="6"
              r="4.5"
              fill="var(--pd-color-text)"
              stroke="var(--pd-color-surface)"
              stroke-width="2"
            >
              <title>{`Current: ${formatTemp(props.currentTempF, props.unit, true)}`}</title>
            </circle>
          </Show>
        </svg>
        <span class="w-8 text-xs font-semibold text-text">
          {formatTemp(props.day.tempMaxF, props.unit)}
        </span>
      </div>
    </button>
  );
}

export function TenDayForecast(props: TenDayForecastProps) {
  const tempUnit = useTempUnit();
  const [selectedIndex, setSelectedIndex] = createSignal(0);
  const [mobileSheetDayIndex, setMobileSheetDayIndex] = createSignal<number | null>(null);
  const optionRefs = new Map<number, HTMLButtonElement>();

  const daily = () => props.forecast?.daily ?? [];
  const hourly = () => props.forecast?.hourly ?? [];
  const nwsSnow = () => props.nwsSnow ?? props.forecast?.nwsSnow ?? null;
  const nwsDailyByDate = createMemo(() => {
    const map = new Map<string, NwsGridpointDailySnow>();
    for (const d of nwsSnow()?.daily ?? []) {
      map.set(d.date, d);
    }
    return map;
  });

  const todayIndex = createMemo(() =>
    findTodayDailyIndex(daily(), {
      timezone: props.forecast?.timezone,
      now: props.now ?? new Date(),
    })
  );
  const todayIsoDate = () => daily()[todayIndex()]?.date;

  createEffect(
    () => ({ locId: props.locationId, today: todayIndex() }),
    ({ today }) => {
      setSelectedIndex(today);
      setMobileSheetDayIndex(null);
    }
  );

  const bounds = createMemo(() => computeThermalBounds(daily()));
  const currentDotPct = createMemo(() => computeCurrentTempDotPct(props.currentTempF, bounds()));

  const safeIndex = () => (daily().length > 0 ? Math.min(selectedIndex(), daily().length - 1) : 0);
  const selectedDay = () => daily()[safeIndex()] ?? null;
  const selectedNwsDay = () => {
    const d = selectedDay();
    return d ? (nwsDailyByDate().get(d.date) ?? null) : null;
  };
  const mobileSheetDay = () => {
    const idx = mobileSheetDayIndex();
    return idx !== null ? (daily()[idx] ?? null) : null;
  };
  const mobileSheetTitle = () => {
    const idx = mobileSheetDayIndex();
    const day = mobileSheetDay();
    return idx !== null && day
      ? formatDayLabel(day.date, idx, todayIsoDate()).fullDate
      : "Day Forecast";
  };

  const handleRowSelect = (idx: number) => {
    setSelectedIndex(idx);
    if (isMobileViewport()) {
      setMobileSheetDayIndex(idx);
    }
  };

  const handleRowKeyDown = (idx: number, e: KeyboardEvent) => {
    const total = daily().length;
    if (total === 0) return;
    let next: number | null = null;
    if (e.key === "ArrowDown") next = Math.min(total - 1, idx + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, idx - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = total - 1;
    if (next === null) return;
    e.preventDefault();
    setSelectedIndex(next);
    optionRefs.get(next)?.focus();
  };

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
            <div class="hidden space-y-4 lg:col-span-7 lg:block">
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
            <div class="hidden lg:order-2 lg:col-span-7 lg:block">
              <ForecastGraphs
                selectedDay={selectedDay()}
                selectedDayIndex={safeIndex()}
                todayIsoDate={todayIsoDate()}
                hourly={hourly()}
                nwsDay={selectedNwsDay()}
                timezone={props.forecast?.timezone}
                now={props.now}
              />
            </div>

            <div
              class="divide-y divide-border/50 lg:order-1 lg:col-span-5"
              role="listbox"
              aria-label="Daily forecast rows"
            >
              <For each={daily()}>
                {(day, idx) => (
                  <ForecastDayRow
                    day={day}
                    nwsDay={nwsDailyByDate().get(day.date) ?? null}
                    index={idx()}
                    todayIsoDate={todayIsoDate()}
                    selected={idx() === safeIndex()}
                    bounds={bounds()}
                    currentTempF={props.currentTempF}
                    currentDotPct={currentDotPct()}
                    unit={tempUnit.unit()}
                    onSelect={() => handleRowSelect(idx())}
                    onKeyDown={(e) => handleRowKeyDown(idx(), e)}
                    registerRef={(el) => optionRefs.set(idx(), el)}
                  />
                )}
              </For>
            </div>
          </div>

          <Sheet
            open={mobileSheetDayIndex() !== null}
            onClose={() => setMobileSheetDayIndex(null)}
            title={mobileSheetTitle()}
          >
            <Show when={mobileSheetDay()}>
              {(day) => (
                <ForecastGraphs
                  selectedDay={day()}
                  selectedDayIndex={mobileSheetDayIndex() ?? safeIndex()}
                  todayIsoDate={todayIsoDate()}
                  hourly={hourly()}
                  nwsDay={nwsDailyByDate().get(day().date) ?? null}
                  timezone={props.forecast?.timezone}
                  now={props.now}
                />
              )}
            </Show>
          </Sheet>
        </Show>
      </section>
    </Show>
  );
}
