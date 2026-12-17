import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { WeatherSvgChart, type ChartSeries } from "@/components/charts/SvgCharts";
import { Cloud, CloudRain, Thermometer, Wind, type IconProps } from "@/components/ui/Icons";
import { SegmentedControl, useChartTheme } from "@/components/ui/Primitives";
import type { DailyForecastPoint, HourlyForecastPoint } from "@/providers/open-meteo/forecast";
import { degToCompass16, formatHourTick } from "@/services/forecast-utils";
import { describeWmoCode } from "@/services/wmo-codes";
import { ForecastDaySummary } from "./ForecastDaySummary";

export type ForecastChartMetric = "temp" | "precip" | "wind" | "clouds";
type ForecastChartScope = "day" | "48h" | "10d";

interface ForecastGraphsProps {
  readonly selectedDay: DailyForecastPoint | null;
  readonly selectedDayIndex: number;
  readonly hourly: readonly HourlyForecastPoint[];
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

export function ForecastGraphs(props: ForecastGraphsProps) {
  const [metric, setMetric] = createSignal<ForecastChartMetric>("temp");
  const [scope, setScope] = createSignal<ForecastChartScope>("day");
  const getChartTheme = useChartTheme();

  createEffect(
    () => props.selectedDayIndex,
    () => {
      setScope("day");
    }
  );

  const chartData = createMemo(() => {
    if (props.hourly.length === 0) return [];
    let slice: readonly HourlyForecastPoint[];
    if (scope() === "day" && props.selectedDay) {
      slice = props.hourly.filter((pt) => pt.date === props.selectedDay!.date);
    } else if (scope() === "48h") {
      slice = props.hourly.slice(0, 48);
    } else {
      slice = props.hourly.filter((_, idx) => idx % 3 === 0);
    }

    const includeDate = scope() !== "day";
    return slice.map((pt) => ({
      tick: formatHourTick(pt.validTime, includeDate),
      condition: describeWmoCode(pt.weatherCode, pt.isDay).shortLabel,
      tempF: pt.tempF,
      feelsLikeF: pt.feelsLikeF,
      dewpointF: pt.dewpointF,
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

  const showFreezingLine = createMemo(() => {
    if (metric() !== "temp") return false;
    const temps = chartData()
      .map((d) => d.tempF)
      .filter((v): v is number => v !== null);
    if (temps.length === 0) return false;
    return Math.min(...temps) <= 38 && Math.max(...temps) >= 26;
  });

  const chartSpec = createMemo((): {
    series: ChartSeries[];
    yUnit: string;
    yMin?: number;
    yMax?: number;
  } => {
    const ct = getChartTheme();
    const data = chartData();
    const m = metric();
    if (m === "temp") {
      return {
        yUnit: "°",
        series: [
          {
            id: "temp",
            label: "Temp",
            color: ct.amber,
            values: data.map((d) => d.tempF),
            kind: "area",
            strokeWidth: 2.2,
            unit: "°F",
          },
          {
            id: "feels",
            label: "Feels Like",
            color: ct.accent,
            values: data.map((d) => d.feelsLikeF),
            dashed: true,
            strokeWidth: 1.6,
            unit: "°F",
          },
          {
            id: "dew",
            label: "Dewpoint",
            color: ct.sage,
            values: data.map((d) => d.dewpointF),
            dashed: true,
            strokeWidth: 1.4,
            unit: "°F",
          },
        ],
      };
    }
    if (m === "precip") {
      const hasSnow = data.some((d) => (d.snowfallIn ?? 0) > 0);
      return {
        yUnit: "%",
        yMin: 0,
        yMax: 100,
        series: [
          {
            id: "prob",
            label: "Precip Chance",
            color: ct.accent,
            values: data.map((d) => d.precipProbPct),
            kind: "area",
            strokeWidth: 2,
            unit: "%",
          },
          {
            id: "precip",
            label: hasSnow ? "Precip" : "Rainfall",
            color: ct.teal,
            values: data.map((d) => (d.precipIn !== null ? Math.min(100, d.precipIn * 100) : null)),
            kind: "bar",
            fillOpacity: 0.65,
            formatValue: (_v, idx) => {
              const raw = data[idx]?.precipIn;
              return raw !== null && raw !== undefined ? `${raw.toFixed(2)}"` : "—";
            },
          },
        ],
      };
    }
    if (m === "wind") {
      return {
        yUnit: " mph",
        yMin: 0,
        series: [
          {
            id: "wind",
            label: "Sustained",
            color: ct.teal,
            values: data.map((d) => d.windMph),
            kind: "area",
            strokeWidth: 2,
            unit: " mph",
          },
          {
            id: "gust",
            label: "Gusts",
            color: ct.amber,
            values: data.map((d) => d.windGustMph),
            dashed: true,
            strokeWidth: 1.7,
            unit: " mph",
          },
        ],
      };
    }
    return {
      yUnit: "%",
      yMin: 0,
      yMax: 100,
      series: [
        {
          id: "clouds",
          label: "Cloud Cover",
          color: ct.muted,
          values: data.map((d) => d.cloudCoverPct),
          kind: "area",
          strokeWidth: 2,
          unit: "%",
        },
        {
          id: "humidity",
          label: "Humidity",
          color: ct.accent,
          values: data.map((d) => d.humidityPct),
          dashed: true,
          strokeWidth: 1.7,
          unit: "%",
        },
      ],
    };
  });

  return (
    <div class="flex h-full flex-col justify-between gap-4">
      <Show when={scope() === "day" && props.selectedDay}>
        {(day) => <ForecastDaySummary day={day()} dayIndex={props.selectedDayIndex} />}
      </Show>

      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <div
          class="scroll-strip inline-flex items-center rounded-full bg-surface-calm p-1 text-xs"
          role="tablist"
          aria-label="Forecast graph metric"
        >
          <For each={METRIC_TABS}>
            {(tab) => {
              const Icon = tab.icon;
              return (
                <button
                  type="button"
                  role="tab"
                  aria-selected={metric() === tab.id ? "true" : "false"}
                  onClick={() => setMetric(tab.id)}
                  class={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 font-medium transition-colors sm:min-h-[34px] sm:px-2.5 sm:py-1 ${
                    metric() === tab.id
                      ? "bg-surface-elevated text-text shadow-xs"
                      : "text-muted hover:text-text"
                  }`}
                >
                  <Icon class="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            }}
          </For>
        </div>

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

      <div class="w-full">
        <Show
          when={chartData().length > 0}
          fallback={
            <div class="flex h-56 items-center justify-center text-xs text-muted">
              Hourly forecast graph data unavailable.
            </div>
          }
        >
          <WeatherSvgChart
            ariaLabel={`Hourly ${metric()} forecast chart`}
            labels={chartData().map((d) => d.tick)}
            series={chartSpec().series}
            yUnit={chartSpec().yUnit}
            yMin={chartSpec().yMin}
            yMax={chartSpec().yMax}
            referenceLines={
              showFreezingLine()
                ? [{ value: 32, color: getChartTheme().accent, label: "32°F" }]
                : undefined
            }
          />
        </Show>
      </div>
    </div>
  );
}
