import { Show } from "solid-js";
import { Cloud, Droplets, Sunrise, Sunset, Wind } from "@/components/ui/Icons";
import { MetricTile } from "@/components/ui/Primitives";
import type { DailyForecastPoint } from "@/lib/types/weather";
import {
  formatDayLabel,
  formatLocalTimeHm,
  formatWindDisplay,
  formatWindGustSub,
} from "@/services/domain/forecast-utils";
import { describeWmoCode } from "@/services/domain/wmo-codes";
import { WeatherIcon } from "./WeatherIcon";

interface ForecastDaySummaryProps {
  readonly day: DailyForecastPoint;
  readonly dayIndex: number;
  readonly todayIsoDate?: string;
}

export function ForecastDaySummary(props: ForecastDaySummaryProps) {
  const dayMeta = () => formatDayLabel(props.day.date, props.dayIndex, props.todayIsoDate);
  const condition = () => describeWmoCode(props.day.weatherCode, true);

  const showFeelsRange = () => {
    const fMin = props.day.feelsLikeMinF;
    const fMax = props.day.feelsLikeMaxF;
    if (fMin === null || fMax === null) return false;
    const maxDiff = props.day.tempMaxF !== null ? Math.abs(fMax - props.day.tempMaxF) : 0;
    const minDiff = props.day.tempMinF !== null ? Math.abs(fMin - props.day.tempMinF) : 0;
    return maxDiff >= 3 || minDiff >= 3;
  };

  const precipSub = () => {
    if ((props.day.snowfallSumIn ?? 0) >= 0.1 && props.day.snowfallSumIn !== null) {
      return `${props.day.snowfallSumIn.toFixed(1)}" snow`;
    }
    if ((props.day.precipSumIn ?? 0) >= 0.01 && props.day.precipSumIn !== null) {
      return `${props.day.precipSumIn.toFixed(2)}"`;
    }
    return null;
  };

  return (
    <div class="space-y-3">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex items-center gap-3">
          <div class="flex h-11 w-11 items-center justify-center rounded-xl bg-surface-calm">
            <WeatherIcon code={props.day.weatherCode} class="h-6 w-6" />
          </div>
          <div>
            <div class="text-xs font-medium text-accent-bright">{dayMeta().fullDate}</div>
            <div class="font-display text-base font-semibold text-text">{condition().label}</div>
          </div>
        </div>

        <div class="num text-right">
          <div class="flex items-baseline justify-end gap-1.5">
            <span class="font-display text-xl font-semibold text-text">
              {props.day.tempMaxF !== null ? `${Math.round(props.day.tempMaxF)}°` : "—"}
            </span>
            <span class="text-sm text-muted">
              / {props.day.tempMinF !== null ? `${Math.round(props.day.tempMinF)}°` : "—"}
            </span>
          </div>
          <Show when={showFeelsRange()}>
            <div class="text-[11px] text-muted">
              Feels {Math.round(props.day.feelsLikeMinF!)}°–{Math.round(props.day.feelsLikeMaxF!)}°
            </div>
          </Show>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <MetricTile
          compact
          icon={<Droplets class="h-3 w-3 text-accent-bright" />}
          label="Precip"
          value={props.day.precipProbMaxPct !== null ? `${props.day.precipProbMaxPct}%` : "—"}
          sub={precipSub()}
        />
        <MetricTile
          compact
          icon={<Wind class="h-3 w-3 text-teal-bright" />}
          label="Wind"
          value={formatWindDisplay(props.day.windMaxMph, props.day.windDirDominantDeg)}
          sub={formatWindGustSub(props.day.windMaxMph, props.day.windGustMaxMph)}
        />
        <MetricTile
          compact
          icon={<Cloud class="h-3 w-3 text-muted" />}
          label="Clouds"
          value={props.day.cloudCoverMeanPct !== null ? `${props.day.cloudCoverMeanPct}%` : "—"}
          sub={props.day.uvIndexMax !== null ? `UV ${Math.round(props.day.uvIndexMax)}` : null}
        />
        <MetricTile
          compact
          label="Daylight"
          value={formatLocalTimeHm(props.day.sunrise)}
          sub={formatLocalTimeHm(props.day.sunset)}
          valIcon={<Sunrise class="h-2.5 w-2.5 text-amber-bright" />}
          subIcon={<Sunset class="h-2.5 w-2.5 text-amber" />}
        />
      </div>
    </div>
  );
}
