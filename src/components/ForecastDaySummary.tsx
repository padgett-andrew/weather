import { Show } from "solid-js";
import { Cloud, Droplets, Snowflake, Sunrise, Sunset, Wind } from "@/components/ui/Icons";
import { MetricTile } from "@/components/ui/Primitives";
import type { DailyForecastPoint, NwsGridpointDailySnow } from "@/lib/types/weather";
import { formatTemp, useTempUnit } from "@/lib/units-preference";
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
  readonly nwsDay?: NwsGridpointDailySnow | null;
}

export function ForecastDaySummary(props: ForecastDaySummaryProps) {
  const tempUnit = useTempUnit();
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

  const primarySnowIn = (): number | null => {
    const nws = props.nwsDay?.snowIn;
    if (nws !== null && nws !== undefined && nws >= 0.1) return nws;
    const om = props.day.snowfallSumIn;
    if (om !== null && om >= 0.1) return om;
    return null;
  };

  const liquidEquivalentIn = (): number | null => {
    const nwsSnow = props.nwsDay?.snowIn;
    const nwsQpf = props.nwsDay?.qpfIn;
    if (
      nwsSnow !== null &&
      nwsSnow !== undefined &&
      nwsSnow >= 0.1 &&
      nwsQpf !== null &&
      nwsQpf !== undefined &&
      nwsQpf >= 0.01
    ) {
      return nwsQpf;
    }
    return props.day.precipSumIn !== null && props.day.precipSumIn >= 0.01
      ? props.day.precipSumIn
      : null;
  };

  const snowSub = (): string | null => {
    const parts: string[] = [];
    const liq = liquidEquivalentIn();
    if (liq !== null) parts.push(`${liq.toFixed(2)}" liquid`);
    if (props.day.precipProbMaxPct !== null) parts.push(`${props.day.precipProbMaxPct}%`);
    return parts.length > 0 ? parts.join(" · ") : null;
  };

  const rainSub = (): string | null => {
    if (props.day.precipSumIn !== null && props.day.precipSumIn >= 0.01) {
      return `${props.day.precipSumIn.toFixed(2)}"`;
    }
    return null;
  };

  return (
    <div class="space-y-3">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex items-center gap-3">
          <div class="flex h-11 w-11 items-center justify-center rounded-xl bg-surface-calm">
            <WeatherIcon code={props.day.weatherCode} class="h-7 w-7" />
          </div>
          <div>
            <div class="text-xs font-medium text-accent-bright">
              {dayMeta().isToday ? `${dayMeta().fullDate} · Day outlook` : dayMeta().fullDate}
            </div>
            <div class="font-display text-base font-semibold text-text">{condition().label}</div>
          </div>
        </div>

        <div class="num text-right">
          <div class="flex items-baseline justify-end gap-1.5">
            <span class="font-display text-xl font-semibold text-text">
              {formatTemp(props.day.tempMaxF, tempUnit.unit())}
            </span>
            <span class="text-sm text-muted">
              / {formatTemp(props.day.tempMinF, tempUnit.unit())}
            </span>
          </div>
          <Show when={showFeelsRange()}>
            <div class="text-[11px] text-muted">
              Feels {formatTemp(props.day.feelsLikeMinF, tempUnit.unit())}–
              {formatTemp(props.day.feelsLikeMaxF, tempUnit.unit())}
            </div>
          </Show>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Show
          when={primarySnowIn()}
          fallback={
            <MetricTile
              compact
              icon={<Droplets class="h-3 w-3 text-accent-bright" />}
              label="Precip"
              value={props.day.precipProbMaxPct !== null ? `${props.day.precipProbMaxPct}%` : "—"}
              sub={rainSub()}
            />
          }
        >
          {(snow) => {
            const val = () =>
              Math.abs(snow() - Math.round(snow())) < 0.05
                ? `${Math.round(snow())}"`
                : `${snow().toFixed(1)}"`;
            return (
              <MetricTile
                compact
                icon={<Snowflake class="h-3 w-3 text-teal-bright" />}
                label="Snow"
                value={val()}
                sub={snowSub()}
                accent="text-teal-bright"
              />
            );
          }}
        </Show>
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
