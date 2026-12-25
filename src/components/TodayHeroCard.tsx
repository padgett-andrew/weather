import { For, Show } from "solid-js";
import { Clock, Droplets, GitCompare, MapPin, Sunset, Wind } from "@/components/ui/Icons";
import { MetricTile, Skeleton } from "@/components/ui/Primitives";
import type { LocationConfig } from "@/lib/config/locations";
import {
  type ForecastApiResponse,
  formatClockTime,
  isTimestampStale,
  type ObservationsApiResponse,
} from "@/lib/types/dashboard";
import type { ActiveAlert } from "@/lib/types/weather";
import { formatTemp, useTempUnit } from "@/lib/units-preference";
import {
  formatLocalTimeHm,
  formatWindDisplay,
  formatWindGustSub,
} from "@/services/domain/forecast-utils";
import type { WeatherNuanceSnapshot } from "@/services/domain/nuance-synthesis";
import {
  buildCalmDayTake,
  formatClimateDepartureNote,
  formatLocationLocalTime,
} from "@/services/domain/sky-mood";
import { selectCurrentHourlyPoint, selectTodayForecast } from "@/services/domain/time-window";
import { describeWmoCode } from "@/services/domain/wmo-codes";
import { CalmForecasterPanel, PrecipAgreementPanel } from "./HeroOutlookPanels";
import { HourlyStrip } from "./HourlyStrip";
import {
  AQI_TEXT_TONE,
  formatConfidenceValue,
  formatModelSpreadSub,
  inferWmoFromDescription,
} from "./hero-helpers";
import { WeatherIcon } from "./WeatherIcon";

interface TodayHeroCardProps {
  readonly location: LocationConfig;
  readonly observations: ObservationsApiResponse | null;
  readonly forecast: ForecastApiResponse | null;
  readonly alerts?: readonly ActiveAlert[];
  readonly nuance: WeatherNuanceSnapshot;
  readonly now?: Date;
  readonly loading: boolean;
  readonly outlookLoading?: boolean;
  readonly onOpenLocations?: () => void;
  readonly onExplainPop: () => void;
  readonly onExplainDewPoint: () => void;
  readonly onExplainModels: () => void;
}

function TodayHeroSkeleton() {
  return (
    <section role="status" aria-label="Loading current conditions" class="space-y-5">
      <div class="space-y-2">
        <Skeleton class="h-8 w-56 rounded-lg" />
        <Skeleton variant="text" class="w-40" />
      </div>
      <div class="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
        <div class="flex items-center gap-4 lg:col-span-5">
          <Skeleton class="h-18 w-18 shrink-0 rounded-2xl" />
          <div class="space-y-2">
            <Skeleton class="h-16 w-36 rounded-xl" />
            <Skeleton variant="text" class="w-44" />
          </div>
        </div>
        <div class="tonal-panel flex flex-col gap-4 p-5 sm:flex-row sm:items-center lg:col-span-7">
          <Skeleton variant="circle" class="h-24 w-24 shrink-0" />
          <div class="min-w-0 flex-1 space-y-2.5">
            <Skeleton class="h-5 w-3/4 rounded-md" />
            <Skeleton variant="text" lines={2} />
          </div>
        </div>
      </div>
      <div class="grid grid-cols-4 gap-2 sm:grid-cols-12">
        <For each={[0, 1, 2, 3, 4, 5, 6, 7]}>
          {() => <Skeleton class="h-24 w-full rounded-xl" />}
        </For>
      </div>
      <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <For each={[0, 1, 2, 3]}>{() => <Skeleton class="h-[72px] w-full rounded-[14px]" />}</For>
      </div>
    </section>
  );
}

export function TodayHeroCard(props: TodayHeroCardProps) {
  const tempUnit = useTempUnit();
  const resolvedNow = () => props.now ?? new Date();
  const timeZone = () => props.forecast?.timezone ?? props.location.timezone;
  const timeWindow = () => ({ timezone: timeZone(), now: resolvedNow() });

  const primaryObs = () =>
    props.observations?.observations.find((o) => o.role === "primary") ??
    props.observations?.observations[0] ??
    null;
  const todayDaily = () => selectTodayForecast(props.forecast?.daily ?? [], timeWindow());
  const nowHourly = () => selectCurrentHourlyPoint(props.forecast?.hourly ?? [], timeWindow());

  const tempF = () => primaryObs()?.tempF ?? nowHourly()?.tempF ?? null;
  const feelsF = () => nowHourly()?.feelsLikeF ?? null;
  const liveWindMph = () => primaryObs()?.windMph ?? null;
  const windMph = () => liveWindMph() ?? nowHourly()?.windMph ?? null;
  const gustMph = () =>
    primaryObs()?.windGustMph ??
    props.observations?.spread.maxGustMph ??
    (liveWindMph() === null ? (nowHourly()?.windGustMph ?? null) : null);
  const windDirDeg = () => primaryObs()?.windDirDeg ?? nowHourly()?.windDirDeg ?? null;
  const wmoCode = () =>
    nowHourly()?.weatherCode ??
    todayDaily()?.weatherCode ??
    inferWmoFromDescription(primaryObs()?.textDescription);

  const conditionLabel = () => {
    const desc = primaryObs()?.textDescription;
    if (desc && desc !== "—") {
      const forecastCond = describeWmoCode(todayDaily()?.weatherCode, true).label;
      if (forecastCond && desc.toLowerCase() !== forecastCond.toLowerCase()) {
        return `${desc} now`;
      }
      return desc;
    }
    return describeWmoCode(wmoCode(), nowHourly()?.isDay ?? true).label;
  };

  const showFeelsLike = () => {
    const t = tempF();
    const f = feelsF();
    return t !== null && f !== null && Math.abs(f - t) >= 3 && Math.round(f) !== Math.round(t);
  };
  const staleObservedAt = () => {
    const ts = primaryObs()?.observedAt;
    return ts && isTimestampStale(ts) ? ts : null;
  };
  const localClock = () => formatLocationLocalTime(resolvedNow(), timeZone());
  const departureNote = () =>
    formatClimateDepartureNote(props.nuance.climateDepartureF, tempUnit.unit());

  const timingSub = () => {
    const pt = props.nuance.precipTiming;
    if (pt.peakProbPct === null || (!pt.hasWetWindow && pt.peakProbPct < 10)) return null;
    return `Peak ${pt.peakProbPct}%`;
  };
  const hasWetTiming = () => props.nuance.precipTiming.hasWetWindow;
  const showSunsetTile = () => !hasWetTiming() && Boolean(todayDaily()?.sunset);
  const airQuality = () => props.forecast?.airQuality ?? null;
  const outlookLoading = () => props.outlookLoading ?? props.loading;

  const isCalmDryMode = () => {
    if (!props.nuance.deconstruction) return false;
    const pct = props.nuance.agreementPct ?? 0;
    const hasAlerts = (props.alerts?.length ?? 0) > 0;
    return pct < 15 && !hasWetTiming() && !props.nuance.upcomingStorm && !hasAlerts;
  };

  const calmTake = () =>
    buildCalmDayTake({
      conditionLabel:
        primaryObs()?.textDescription ||
        describeWmoCode(wmoCode(), nowHourly()?.isDay ?? true).label,
      windMph: windMph(),
      gustMph: gustMph(),
      dewpointLabel: props.nuance.dewPointComfort.label,
      departureF: props.nuance.climateDepartureF,
      airQuality: airQuality(),
      unit: tempUnit.unit(),
    });

  const headlineText = () =>
    !outlookLoading() && !props.nuance.deconstruction
      ? "Outlook unavailable"
      : props.nuance.decisionHeadline;
  const detailText = () =>
    !outlookLoading() && !props.nuance.deconstruction ? "" : props.nuance.decisionDetail;

  const tileGridClass = () => {
    const count = (hasWetTiming() || showSunsetTile() ? 1 : 0) + 3 + (airQuality() ? 1 : 0);
    if (count >= 5) return "grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5";
    if (count === 4) return "grid grid-cols-2 gap-2.5 lg:grid-cols-4";
    return "grid grid-cols-1 gap-2.5 sm:grid-cols-3";
  };

  return (
    <Show
      when={!(props.loading && !props.observations && !props.forecast)}
      fallback={<TodayHeroSkeleton />}
    >
      <section class="space-y-5">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <Show
              when={props.onOpenLocations}
              fallback={
                <h1 class="font-display text-2xl font-semibold tracking-tight text-text sm:text-3xl">
                  {props.location.name}, {props.location.state}
                </h1>
              }
            >
              <button
                type="button"
                onClick={() => props.onOpenLocations?.()}
                class="group inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-0"
                aria-label={`${props.location.name}, ${props.location.state} — Change location`}
              >
                <h1 class="font-display text-2xl font-semibold tracking-tight text-text transition group-hover:text-accent-bright sm:text-3xl">
                  {props.location.name}, {props.location.state}
                </h1>
                <MapPin class="h-4 w-4 text-muted transition group-hover:text-accent-bright" />
              </button>
            </Show>
            <Show when={localClock()}>
              {(clock) => <span class="num text-xs text-muted">{clock()}</span>}
            </Show>
          </div>
          <Show when={staleObservedAt()}>
            {(ts) => (
              <span class="num text-[11px] text-muted">
                Observed {formatClockTime(ts(), props.location.timezone)}
              </span>
            )}
          </Show>
        </div>

        <div class="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
          <div class="space-y-2 lg:col-span-5">
            <div class="flex items-center gap-4">
              <WeatherIcon
                code={wmoCode()}
                isDay={nowHourly()?.isDay ?? true}
                class="h-16 w-16 sm:h-20 sm:w-20"
              />
              <div>
                <div class="flex items-baseline gap-3">
                  <span class="num font-display text-[72px] font-medium leading-none tracking-[-0.03em] text-text sm:text-[84px]">
                    {formatTemp(tempF(), tempUnit.unit())}
                  </span>
                  <Show when={todayDaily()}>
                    {(d) => (
                      <span class="num text-sm text-text-secondary">
                        H {formatTemp(d().tempMaxF, tempUnit.unit())} · L{" "}
                        {formatTemp(d().tempMinF, tempUnit.unit())}
                      </span>
                    )}
                  </Show>
                </div>
                <p class="mt-1 text-sm font-medium text-text-secondary">
                  {conditionLabel()}
                  {showFeelsLike() ? ` · Feels like ${formatTemp(feelsF(), tempUnit.unit())}` : ""}
                </p>
              </div>
            </div>
          </div>

          <Show
            when={isCalmDryMode()}
            fallback={
              <PrecipAgreementPanel
                agreementPct={props.nuance.agreementPct}
                decisionTone={props.nuance.decisionTone}
                headline={headlineText()}
                detail={detailText()}
                onExplainPop={props.onExplainPop}
              />
            }
          >
            <CalmForecasterPanel
              take={calmTake()}
              agreementPct={props.nuance.agreementPct}
              departureNote={departureNote()}
              onExplainPop={props.onExplainPop}
            />
          </Show>
        </div>

        <HourlyStrip
          hourly={props.forecast?.hourly ?? []}
          timezone={timeZone()}
          now={resolvedNow()}
        />

        <div class={tileGridClass()}>
          <Show when={hasWetTiming()}>
            <MetricTile
              icon={<Clock class="h-3.5 w-3.5 text-accent-bright" />}
              label="Precip Timing"
              value={props.nuance.precipTiming.windowLabel ?? "—"}
              sub={timingSub()}
            />
          </Show>
          <Show when={showSunsetTile()}>
            <MetricTile
              icon={<Sunset class="h-3.5 w-3.5 text-amber-bright" />}
              label="Sunset"
              value={formatLocalTimeHm(todayDaily()?.sunset)}
              sub={
                todayDaily()?.sunrise ? `Sunrise ${formatLocalTimeHm(todayDaily()?.sunrise)}` : null
              }
            />
          </Show>
          <MetricTile
            icon={<Droplets class="h-3.5 w-3.5 text-teal-bright" />}
            label="Dew Point"
            value={formatTemp(props.nuance.dewPointComfort.dewpointF, tempUnit.unit())}
            sub={props.nuance.dewPointComfort.label || null}
            onExplain={props.onExplainDewPoint}
            explainLabel="Why dew point beats relative humidity"
          />
          <MetricTile
            icon={<Wind class="h-3.5 w-3.5 text-sage-bright" />}
            label="Wind"
            value={formatWindDisplay(windMph(), windDirDeg())}
            sub={formatWindGustSub(windMph(), gustMph())}
          />
          <Show when={airQuality()}>
            {(aqi) => (
              <MetricTile
                label="Air Quality"
                value={aqi().usAqi !== null ? `${aqi().usAqi} · ${aqi().category}` : aqi().category}
                sub={aqi().pm25 !== null ? `PM2.5 ${aqi().pm25} µg/m³` : null}
                accent={AQI_TEXT_TONE[aqi().tone]}
              />
            )}
          </Show>
          <MetricTile
            icon={<GitCompare class="h-3.5 w-3.5 text-violet-bright" />}
            label="Confidence"
            value={formatConfidenceValue(props.nuance.modelConsensus, props.loading)}
            sub={formatModelSpreadSub(props.nuance.modelConsensus, tempUnit.unit())}
            onExplain={props.onExplainModels}
            explainLabel="How forecast confidence works"
          />
        </div>
      </section>
    </Show>
  );
}
