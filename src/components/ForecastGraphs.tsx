import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { WeatherSvgChart } from "@/components/charts/SvgCharts";
import { Cloud, CloudRain, type IconProps, Thermometer, Wind } from "@/components/ui/Icons";
import { SegmentedControl, useChartTheme } from "@/components/ui/Primitives";
import type {
  DailyForecastPoint,
  HourlyForecastPoint,
  NwsGridpointDailySnow,
} from "@/lib/types/weather";
import { convertTempFromF, useTempUnit } from "@/lib/units-preference";
import { degToCompass16, formatHourTick } from "@/services/domain/forecast-utils";
import { findCurrentHourIndex } from "@/services/domain/time-window";
import { describeWmoCode } from "@/services/domain/wmo-codes";
import { ForecastDaySummary } from "./ForecastDaySummary";
import {
  buildForecastChartSpec,
  type ForecastChartDatum,
  type ForecastChartMetric,
  type ForecastChartScope,
  type PrecipPlotMode,
} from "./forecast-chart-spec";

interface ForecastGraphsProps {
  readonly selectedDay: DailyForecastPoint | null;
  readonly selectedDayIndex: number;
  readonly todayIsoDate?: string;
  readonly hourly: readonly HourlyForecastPoint[];
  readonly nwsDay?: NwsGridpointDailySnow | null;
  readonly timezone?: string;
  readonly now?: Date;
}

const METRIC_TABS: readonly {
  readonly id: ForecastChartMetric;
  readonly label: string;
  readonly icon: (props: IconProps) => JSX.Element;
}[] = [
  { id: "temp", label: "Temp", icon: Thermometer },
  { id: "precip", label: "Precip", icon: CloudRain },
  { id: "wind", label: "Wind", icon: Wind },
  { id: "clouds", label: "Clouds", icon: Cloud },
];

export function sliceForecastHourlyScope(
  hourly: readonly HourlyForecastPoint[],
  scope: ForecastChartScope,
  selectedDay: DailyForecastPoint | null,
  options?: { timezone?: string; now?: Date; nowIso?: string }
): readonly HourlyForecastPoint[] {
  if (hourly.length === 0) return [];
  if (scope === "day" && selectedDay) {
    return hourly.filter((pt) => pt.date === selectedDay.date);
  }
  const startIdx = findCurrentHourIndex(
    hourly.map((pt) => pt.validTime),
    options
  );
  if (scope === "48h") {
    return hourly.slice(startIdx, startIdx + 48);
  }
  return hourly.slice(startIdx).filter((_, idx) => idx % 3 === 0);
}

function ForecastMetricTabs(props: {
  readonly metric: ForecastChartMetric;
  readonly onSelect: (metric: ForecastChartMetric) => void;
}) {
  const tabRefs: (HTMLButtonElement | undefined)[] = [];
  const handleKeyDown = (e: KeyboardEvent, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % METRIC_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + METRIC_TABS.length) % METRIC_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = METRIC_TABS.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    const nextTab = METRIC_TABS[nextIdx];
    if (!nextTab) return;
    props.onSelect(nextTab.id);
    tabRefs[nextIdx]?.focus();
  };

  return (
    <div
      class="scroll-strip inline-flex items-center rounded-full bg-surface-calm p-1 text-xs"
      role="tablist"
      aria-label="Forecast graph metric"
    >
      <For each={METRIC_TABS}>
        {(tab, idx) => {
          const Icon = tab.icon;
          const selected = () => props.metric === tab.id;
          return (
            <button
              ref={(el) => {
                tabRefs[idx()] = el;
              }}
              type="button"
              role="tab"
              tabindex={selected() ? 0 : -1}
              aria-selected={selected() ? "true" : "false"}
              onClick={() => props.onSelect(tab.id)}
              onKeyDown={(e) => handleKeyDown(e, idx())}
              class={[
                "inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[34px] sm:px-2.5 sm:py-1",
                selected()
                  ? "bg-surface-elevated text-text shadow-xs"
                  : "text-muted hover:text-text",
              ]}
            >
              <Icon class="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        }}
      </For>
    </div>
  );
}

export function ForecastGraphs(props: ForecastGraphsProps) {
  const [metric, setMetric] = createSignal<ForecastChartMetric>("temp");
  const [scope, setScope] = createSignal<ForecastChartScope>("day");
  const [precipMode, setPrecipMode] = createSignal<PrecipPlotMode>("snow");
  const getChartTheme = useChartTheme();
  const tempUnit = useTempUnit();

  createEffect(
    () => `${props.selectedDayIndex}:${props.selectedDay?.date ?? ""}`,
    () => {
      setScope("day");
    }
  );

  const hourlySlice = createMemo(() =>
    sliceForecastHourlyScope(props.hourly, scope(), props.selectedDay, {
      timezone: props.timezone,
      now: props.now ?? new Date(),
    })
  );

  const chartData = createMemo<ForecastChartDatum[]>(() => {
    const slice = hourlySlice();
    if (slice.length === 0) return [];

    const unit = tempUnit.unit();
    const includeDate = scope() !== "day";
    return slice.map((pt) => ({
      tick: formatHourTick(pt.validTime, includeDate),
      condition: describeWmoCode(pt.weatherCode, pt.isDay).shortLabel,
      tempF: convertTempFromF(pt.tempF, unit),
      feelsLikeF: convertTempFromF(pt.feelsLikeF, unit),
      dewpointF: convertTempFromF(pt.dewpointF, unit),
      precipProbPct: pt.precipProbPct,
      precipIn: pt.precipIn,
      snowfallIn: pt.snowfallIn,
      windMph: pt.windMph,
      windGustMph: pt.windGustMph,
      windCompass: degToCompass16(pt.windDirDeg),
      cloudCoverPct: pt.cloudCoverPct,
      humidityPct: pt.humidityPct,
    }));
  });

  const hasSnowInSlice = createMemo(() => chartData().some((d) => (d.snowfallIn ?? 0) > 0));

  const nowVerticalMarker = createMemo(() => {
    if (
      scope() !== "day" ||
      !props.todayIsoDate ||
      props.selectedDay?.date !== props.todayIsoDate
    ) {
      return undefined;
    }
    const slice = hourlySlice();
    if (slice.length === 0) return undefined;
    const idx = findCurrentHourIndex(
      slice.map((p) => p.validTime),
      { timezone: props.timezone, now: props.now ?? new Date() }
    );
    return [{ index: idx, color: getChartTheme().accent, label: "Now" }];
  });

  const freezingRef = () => (tempUnit.unit() === "C" ? 0 : 32);

  const showFreezingLine = createMemo(() => {
    if (metric() !== "temp") return false;
    const temps = chartData()
      .map((d) => d.tempF)
      .filter((v): v is number => v !== null);
    if (temps.length === 0) return false;
    const freeze = freezingRef();
    const pad = tempUnit.unit() === "C" ? 4 : 6;
    return Math.min(...temps) <= freeze + pad && Math.max(...temps) >= freeze - pad;
  });

  const chartSpec = createMemo(() =>
    buildForecastChartSpec(metric(), chartData(), getChartTheme(), precipMode())
  );

  return (
    <div class="flex h-full flex-col justify-between gap-4">
      <Show when={scope() === "day" && props.selectedDay}>
        {(day) => (
          <ForecastDaySummary
            day={day()}
            dayIndex={props.selectedDayIndex}
            todayIsoDate={props.todayIsoDate}
            nwsDay={props.nwsDay}
          />
        )}
      </Show>

      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <ForecastMetricTabs metric={metric()} onSelect={setMetric} />

        <div class="flex flex-wrap items-center gap-2">
          <Show when={metric() === "precip" && hasSnowInSlice()}>
            <SegmentedControl
              value={precipMode()}
              onChange={setPrecipMode}
              ariaLabel="Precipitation display"
              options={[
                { value: "snow", label: "Snow" },
                { value: "liquid", label: "Liquid" },
              ]}
            />
          </Show>

          <SegmentedControl
            value={scope()}
            onChange={setScope}
            ariaLabel="Forecast chart timeframe"
            options={[
              { value: "day", label: "Day" },
              { value: "48h", label: "48h" },
              { value: "10d", label: "10-Day" },
            ]}
          />
        </div>
      </div>

      <div class="w-full">
        <Show
          when={chartData().length > 0}
          fallback={
            <div class="flex h-56 items-center justify-center text-xs text-muted">
              Hourly chart unavailable.
            </div>
          }
        >
          <WeatherSvgChart
            ariaLabel={`Hourly ${metric()} forecast chart`}
            labels={chartData().map((d) => d.tick)}
            readoutNotes={chartData().map((d) => d.condition)}
            series={chartSpec().series}
            yUnit={chartSpec().yUnit}
            yMin={chartSpec().yMin}
            yMax={chartSpec().yMax}
            yRightUnit={chartSpec().yRightUnit}
            yRightMin={chartSpec().yRightMin}
            yRightMax={chartSpec().yRightMax}
            verticalMarkers={nowVerticalMarker()}
            referenceLines={
              showFreezingLine()
                ? [
                    {
                      value: freezingRef(),
                      color: getChartTheme().accent,
                      label: `${freezingRef()}°`,
                    },
                  ]
                : undefined
            }
          />
        </Show>
      </div>
    </div>
  );
}
