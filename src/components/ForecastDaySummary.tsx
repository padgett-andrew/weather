import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { Cloud, Droplets, Sunrise, Sunset, Wind } from "@/components/ui/Icons";
import type { DailyForecastPoint } from "@/providers/open-meteo/forecast";
import { degToCompass16, formatDayLabel, formatLocalTimeHm } from "@/services/forecast-utils";
import { describeWmoCode } from "@/services/wmo-codes";
import { WeatherIcon } from "./WeatherIcon";

interface ForecastDaySummaryProps {
  readonly day: DailyForecastPoint;
  readonly dayIndex: number;
}

export function ForecastDaySummary(props: ForecastDaySummaryProps) {
  const dayMeta = () => formatDayLabel(props.day.date, props.dayIndex);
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

  const windValue = () => {
    if (props.day.windMaxMph === null) return "—";
    const speed = Math.round(props.day.windMaxMph);
    if (speed === 0) return "Calm";
    const dir =
      props.day.windDirDominantDeg !== null
        ? degToCompass16(props.day.windDirDominantDeg)
        : null;
    return dir && dir !== "—" ? `${dir} ${speed} mph` : `${speed} mph`;
  };

  const windSub = () => {
    const g = props.day.windGustMaxMph;
    const w = props.day.windMaxMph;
    if (g === null) return null;
    if (w !== null && g <= w + 3) return null;
    return `Gusts ${Math.round(g)} mph`;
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
        <DetailStat
          icon={<Droplets class="h-3 w-3 text-accent-bright" />}
          label="Precip"
          value={props.day.precipProbMaxPct !== null ? `${props.day.precipProbMaxPct}%` : "—"}
          sub={precipSub()}
        />
        <DetailStat
          icon={<Wind class="h-3 w-3 text-teal-bright" />}
          label="Wind"
          value={windValue()}
          sub={windSub()}
        />
        <DetailStat
          icon={<Cloud class="h-3 w-3 text-muted" />}
          label="Clouds"
          value={props.day.cloudCoverMeanPct !== null ? `${props.day.cloudCoverMeanPct}%` : "—"}
          sub={props.day.uvIndexMax !== null ? `UV ${Math.round(props.day.uvIndexMax)}` : null}
        />
        <DetailStat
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

function DetailStat(props: {
  readonly icon?: JSX.Element;
  readonly label: string;
  readonly value: string;
  readonly sub?: string | null;
  readonly valIcon?: JSX.Element;
  readonly subIcon?: JSX.Element;
}) {
  return (
    <div class="tonal-tile px-3 py-2.5">
      <div class="flex items-center gap-1 text-[11px] font-medium text-muted">
        {props.icon}
        <span>{props.label}</span>
      </div>
      <div class="num mt-1 flex items-center gap-1 text-xs font-semibold text-text">
        {props.valIcon}
        <span class="truncate">{props.value}</span>
      </div>
      <Show when={props.sub}>
        {(s) => (
          <div class="num mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted">
            {props.subIcon}
            <span class="truncate">{s()}</span>
          </div>
        )}
      </Show>
    </div>
  );
}
