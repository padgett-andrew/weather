import type { JSX } from "@solidjs/web";
import { Cloud, Droplets, Sun, Sunrise, Sunset, Wind } from "@/components/ui/Icons";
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

  return (
    <div class="space-y-3 border-b border-border pb-3.5">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex items-center gap-3">
          <div class="flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface">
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
              / {props.day.tempMinF !== null ? `${Math.round(props.day.tempMinF)}°F` : "—"}
            </span>
          </div>
          <div class="text-[11px] text-muted">
            Feels{" "}
            {props.day.feelsLikeMaxF !== null && props.day.feelsLikeMinF !== null
              ? `${Math.round(props.day.feelsLikeMinF)}°–${Math.round(props.day.feelsLikeMaxF)}°`
              : "—"}
          </div>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <DetailStat
          icon={<Droplets class="h-3 w-3 text-accent-bright" />}
          label="Precip"
          value={props.day.precipProbMaxPct !== null ? `${props.day.precipProbMaxPct}%` : "—"}
          sub={
            (props.day.snowfallSumIn ?? 0) >= 0.1
              ? `${props.day.snowfallSumIn?.toFixed(1)}" snow`
              : props.day.precipSumIn !== null
                ? `${props.day.precipSumIn.toFixed(2)}" QPF`
                : "—"
          }
        />
        <DetailStat
          icon={<Wind class="h-3 w-3 text-teal-bright" />}
          label="Wind"
          value={
            props.day.windMaxMph !== null
              ? `${degToCompass16(props.day.windDirDominantDeg)} ${Math.round(props.day.windMaxMph)} mph`
              : "—"
          }
          sub={
            props.day.windGustMaxMph !== null
              ? `Gusts ${Math.round(props.day.windGustMaxMph)} mph`
              : "—"
          }
        />
        <DetailStat
          icon={<Cloud class="h-3 w-3 text-muted" />}
          label="Sky / UV"
          value={
            props.day.cloudCoverMeanPct !== null ? `${props.day.cloudCoverMeanPct}% cloud` : "—"
          }
          sub={props.day.uvIndexMax !== null ? `UV ${props.day.uvIndexMax.toFixed(1)}` : "UV —"}
        />
        <DetailStat
          icon={<Sun class="h-3 w-3 text-amber-bright" />}
          label="Daylight"
          value={formatLocalTimeHm(props.day.sunrise)}
          sub={`Set ${formatLocalTimeHm(props.day.sunset)}`}
          valIcon={<Sunrise class="h-2.5 w-2.5 text-amber-bright" />}
          subIcon={<Sunset class="h-2.5 w-2.5 text-amber" />}
        />
      </div>
    </div>
  );
}

function DetailStat(props: {
  readonly icon: JSX.Element;
  readonly label: string;
  readonly value: string;
  readonly sub: string;
  readonly valIcon?: JSX.Element;
  readonly subIcon?: JSX.Element;
}) {
  return (
    <div class="rounded-xl border border-border bg-surface px-2.5 py-2">
      <div class="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted">
        {props.icon}
        <span>{props.label}</span>
      </div>
      <div class="num mt-1 flex items-center gap-1 text-xs font-semibold text-text">
        {props.valIcon}
        <span class="truncate">{props.value}</span>
      </div>
      <div class="num mt-0.5 flex items-center gap-1 truncate text-[10px] text-muted">
        {props.subIcon}
        <span class="truncate">{props.sub}</span>
      </div>
    </div>
  );
}
