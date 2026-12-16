import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { ArrowRight, Clock, Droplets, GitCompare, Wind } from "@/components/ui/Icons";
import { Badge, InfoHint, Skeleton, type SemanticTone } from "@/components/ui/Primitives";
import type { LocationConfig } from "@/lib/config/locations";
import {
  formatClockTime,
  type ClimateApiResponse,
  type ForecastApiResponse,
  type ObservationsApiResponse,
} from "@/lib/types/dashboard";
import { degToCompass16 } from "@/services/forecast-utils";
import type { WeatherNuanceSnapshot } from "@/services/nuance-synthesis";
import { describeWmoCode } from "@/services/wmo-codes";
import type { WeatherTab } from "./AppHeader";
import { WeatherIcon } from "./WeatherIcon";

interface TodayHeroCardProps {
  readonly location: LocationConfig;
  readonly observations: ObservationsApiResponse | null;
  readonly forecast: ForecastApiResponse | null;
  readonly climate: ClimateApiResponse | null;
  readonly nuance: WeatherNuanceSnapshot;
  readonly lastRefreshed: string | null;
  readonly loading: boolean;
  readonly onSelectTab: (tab: WeatherTab) => void;
  readonly onExplainPop: () => void;
  readonly onExplainDewPoint: () => void;
  readonly onExplainModels: () => void;
}

const REGIME_TEXT: Record<string, { label: string; tone: SemanticTone }> = {
  dry: { label: "Dry subsidence", tone: "sage" },
  "convective-popups": { label: "Scattered convective", tone: "amber" },
  "organized-convective": { label: "Organized storms", tone: "rose" },
  "mixed-frontal": { label: "Frontal / showery", tone: "accent" },
  "stratiform-synoptic": { label: "Steady synoptic", tone: "violet" },
  unknown: { label: "Analyzing sky", tone: "neutral" },
};

const RING_STROKE: Record<SemanticTone, string> = {
  accent: "var(--pd-color-accent)",
  sage: "var(--pd-color-sage)",
  teal: "var(--pd-color-teal)",
  amber: "var(--pd-color-amber)",
  violet: "var(--pd-color-violet)",
  rose: "var(--pd-color-rose)",
  neutral: "var(--pd-color-muted)",
};

function inferWmoFromDescription(text: string | null | undefined): number | null {
  if (!text) return null;
  const s = text.toLowerCase();
  if (s.includes("thunder") || s.includes("storm")) return 95;
  if (s.includes("freezing") || s.includes("sleet") || s.includes("ice")) return 66;
  if (s.includes("snow") || s.includes("flurr") || s.includes("blizzard")) return 71;
  if (s.includes("drizzle")) return 51;
  if (s.includes("rain") || s.includes("shower")) return 61;
  if (s.includes("fog") || s.includes("mist") || s.includes("haze")) return 45;
  if (s.includes("overcast") || s.includes("mostly cloudy")) return 3;
  if (s.includes("partly") || s.includes("few clouds") || s.includes("scattered")) return 2;
  if (s.includes("mostly clear") || s.includes("clear") || s.includes("fair") || s.includes("sunny"))
    return 0;
  return null;
}

export function TodayHeroCard(props: TodayHeroCardProps) {
  const primaryObs = () =>
    props.observations?.observations.find((o) => o.role === "primary") ??
    props.observations?.observations[0] ??
    null;
  const todayDaily = () => props.forecast?.daily[0] ?? null;
  const nowHourly = () => props.forecast?.hourly[0] ?? null;

  const tempF = () => primaryObs()?.tempF ?? nowHourly()?.tempF ?? null;
  const feelsF = () => nowHourly()?.feelsLikeF ?? null;
  const windMph = () => primaryObs()?.windMph ?? nowHourly()?.windMph ?? null;
  const gustMph = () =>
    primaryObs()?.windGustMph ??
    props.observations?.spread.maxGustMph ??
    nowHourly()?.windGustMph ??
    null;
  const windDir = () => degToCompass16(primaryObs()?.windDirDeg ?? nowHourly()?.windDirDeg ?? null);
  const wmoCode = () =>
    nowHourly()?.weatherCode ??
    todayDaily()?.weatherCode ??
    inferWmoFromDescription(primaryObs()?.textDescription);
  const conditionLabel = () => {
    const desc = primaryObs()?.textDescription;
    if (desc && desc !== "—") return desc;
    return describeWmoCode(wmoCode(), nowHourly()?.isDay ?? true).label;
  };

  const r = 42;
  const circ = 2 * Math.PI * r;
  const dashOffset = () => {
    const pct = props.nuance.agreementPct ?? 0;
    return circ * (1 - Math.max(0, Math.min(100, pct)) / 100);
  };
  const regime = () =>
    REGIME_TEXT[props.nuance.deconstruction?.regime ?? "unknown"] ?? REGIME_TEXT.unknown!;

  return (
    <Show
      when={!(props.loading && !props.observations && !props.forecast)}
      fallback={
        <section role="status" aria-label="Loading current conditions" class="space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <Skeleton variant="text" class="w-48" />
            <Skeleton variant="text" class="w-24" />
          </div>
          <div class="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
            <div class="space-y-2.5 lg:col-span-5">
              <div class="flex items-center gap-4">
                <Skeleton class="h-16 w-16 shrink-0 rounded-2xl" />
                <div class="space-y-2">
                  <Skeleton class="h-12 w-32 rounded-xl" />
                  <Skeleton variant="text" class="w-40" />
                </div>
              </div>
              <Skeleton variant="text" class="w-36" />
            </div>
            <div class="tonal-panel flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5 lg:col-span-7">
              <Skeleton variant="circle" class="h-24 w-24 shrink-0" />
              <div class="min-w-0 flex-1 space-y-2.5">
                <div class="flex gap-2">
                  <Skeleton class="h-5 w-28 rounded-full" />
                  <Skeleton class="h-5 w-32 rounded-full" />
                </div>
                <Skeleton class="h-5 w-3/4 rounded-md" />
                <Skeleton variant="text" lines={2} />
              </div>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <For each={[0, 1, 2, 3]}>
              {() => <Skeleton class="h-[78px] w-full rounded-[14px]" />}
            </For>
          </div>
        </section>
      }
    >
      <section class="space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-medium text-text">
              {props.location.name}, {props.location.state}
            </span>
            <span aria-hidden="true">·</span>
            <span class="num">
              NWS {props.location.nwsOffice} / {props.location.nexradSite}
            </span>
            <Show when={props.nuance.climateDepartureF !== null}>
              <Badge
                tone={Math.abs(props.nuance.climateDepartureF!) >= 12 ? "amber" : "neutral"}
                class="num"
              >
                {props.nuance.climateDepartureF! > 0 ? "+" : ""}
                {props.nuance.climateDepartureF}° vs normal
              </Badge>
            </Show>
          </div>
          <Show when={props.lastRefreshed}>
            <span class="num text-[11px] text-muted">
              Observed {formatClockTime(primaryObs()?.observedAt ?? props.lastRefreshed!)}
            </span>
          </Show>
        </div>

        <div class="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
          <div class="space-y-2.5 lg:col-span-5">
            <div class="flex items-center gap-4">
              <div class="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-surface-calm">
                <WeatherIcon code={wmoCode()} class="h-9 w-9" />
              </div>
              <div>
                <div class="flex items-baseline gap-2.5">
                  <span class="num font-display text-5xl font-semibold tracking-tight text-text sm:text-6xl">
                    {tempF() !== null ? `${Math.round(tempF()!)}°` : "—"}
                  </span>
                  <Show when={todayDaily()}>
                    {(d) => (
                      <span class="num text-sm text-text-secondary">
                        H {d().tempMaxF !== null ? `${Math.round(d().tempMaxF!)}°` : "—"} · L{" "}
                        {d().tempMinF !== null ? `${Math.round(d().tempMinF!)}°` : "—"}
                      </span>
                    )}
                  </Show>
                </div>
                <p class="mt-0.5 text-sm font-medium text-text-secondary">
                  {conditionLabel()}
                  {feelsF() !== null && tempF() !== null && Math.abs(feelsF()! - tempF()!) >= 3
                    ? ` · Feels like ${Math.round(feelsF()!)}°`
                    : ""}
                </p>
              </div>
            </div>

            <Show
              when={
                props.climate?.climate.normalHighF !== null &&
                props.climate?.climate.normalHighF !== undefined
              }
            >
              <p class="num text-xs text-muted">
                {props.climate!.climate.dateLabel} normal:{" "}
                {Math.round(props.climate!.climate.normalHighF!)}° /{" "}
                {props.climate!.climate.normalLowF !== null
                  ? `${Math.round(props.climate!.climate.normalLowF!)}°F`
                  : "—"}
              </p>
            </Show>
          </div>

          <div class="tonal-panel flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5 lg:col-span-7">
            <button
              type="button"
              onClick={() => props.onExplainPop()}
              class="group relative flex h-24 w-24 shrink-0 cursor-pointer items-center justify-center self-start sm:self-center"
              aria-label="Explain precipitation agreement ring"
            >
              <svg viewBox="0 0 100 100" class="h-24 w-24 -rotate-90">
                <circle
                  cx="50"
                  cy="50"
                  r={r}
                  fill="none"
                  stroke="var(--pd-color-border-strong)"
                  stroke-width="7"
                />
                <circle
                  cx="50"
                  cy="50"
                  r={r}
                  fill="none"
                  stroke={RING_STROKE[props.nuance.decisionTone]}
                  stroke-width="7"
                  stroke-linecap="round"
                  stroke-dasharray={String(circ)}
                  stroke-dashoffset={String(dashOffset())}
                  class="transition-all duration-500 motion-reduce:transition-none"
                />
              </svg>
              <div class="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span class="num font-display text-xl font-semibold text-text">
                  {props.nuance.agreementPct !== null ? `${props.nuance.agreementPct}%` : "—"}
                </span>
                <span class="text-[9.5px] font-medium uppercase tracking-normal text-muted">
                  Wet models
                </span>
              </div>
            </button>

            <div class="min-w-0 flex-1 space-y-2">
              <div class="flex flex-wrap items-center gap-1.5">
                <Badge tone={regime().tone}>{regime().label}</Badge>
                <Show when={props.nuance.conditionalP50In !== null}>
                  <Badge tone="accent" class="num">
                    If it hits: {props.nuance.conditionalP50In!.toFixed(2)}&quot;
                    {props.nuance.conditionalP90In !== null
                      ? ` (P90 ${props.nuance.conditionalP90In!.toFixed(2)}")`
                      : ""}
                  </Badge>
                </Show>
              </div>

              <div class="flex items-center gap-1.5">
                <h2 class="font-display text-lg font-semibold leading-snug tracking-tight text-text">
                  {props.nuance.decisionHeadline}
                </h2>
                <InfoHint
                  label="What does precipitation agreement vs. conditional rainfall mean?"
                  onClick={() => props.onExplainPop()}
                />
              </div>
              <p class="text-xs leading-relaxed text-text-secondary">
                {props.nuance.decisionDetail}
              </p>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <NuanceTile
            icon={<Clock class="h-3.5 w-3.5 text-accent-bright" />}
            label="24h Timing"
            value={props.nuance.precipTiming.windowLabel ?? "Dry 24h"}
            sub={
              props.nuance.precipTiming.peakProbPct !== null
                ? `Peak hourly ${props.nuance.precipTiming.peakProbPct}%`
                : "No wet hours"
            }
          />
          <NuanceTile
            icon={<Droplets class="h-3.5 w-3.5 text-teal-bright" />}
            label="Dew Point"
            value={props.nuance.dewPointComfort.label}
            sub={
              props.nuance.dewPointComfort.dewpointF !== null
                ? `Dew point ${props.nuance.dewPointComfort.dewpointF}°F`
                : "Awaiting obs"
            }
            onExplain={props.onExplainDewPoint}
            explainLabel="Why dew point beats relative humidity"
          />
          <NuanceTile
            icon={<Wind class="h-3.5 w-3.5 text-sage-bright" />}
            label="Wind & Gusts"
            value={windMph() !== null ? `${windDir()} ${Math.round(windMph()!)} mph` : "Calm / —"}
            sub={
              gustMph() !== null ? `Gusts up to ${Math.round(gustMph()!)} mph` : "Steady breeze"
            }
          />
          <NuanceTile
            icon={<GitCompare class="h-3.5 w-3.5 text-violet-bright" />}
            label="Model Consensus"
            value={
              props.nuance.modelConsensus.activeCount > 0
                ? props.nuance.modelConsensus.label
                : props.loading
                  ? "Loading"
                  : "Unavailable"
            }
            sub={
              props.nuance.modelConsensus.activeCount > 0
                ? `${props.nuance.modelConsensus.activeCount} NWP suites`
                : props.loading
                  ? "Comparing NWP suites"
                  : "NWP upstream rate-limited"
            }
            onExplain={props.onExplainModels}
            explainLabel="How multi-model consensus works"
          />
        </div>

        <div class="hidden flex-wrap items-center gap-2 pt-1 text-xs md:flex">
          <span class="text-muted">Dig deeper:</span>
          <DeepLink label="Live Radar & METARs" onClick={() => props.onSelectTab("radar")} />
          <DeepLink label="Ensemble & 5-Model Lab" onClick={() => props.onSelectTab("models")} />
          <DeepLink
            label={`NWS ${props.location.nwsOffice} Forecaster Notes`}
            onClick={() => props.onSelectTab("discussion")}
          />
        </div>
      </section>
    </Show>
  );
}

function NuanceTile(props: {
  readonly icon: JSX.Element;
  readonly label: string;
  readonly value: string;
  readonly sub: string;
  readonly onExplain?: () => void;
  readonly explainLabel?: string;
}) {
  return (
    <div class="tonal-tile px-3.5 py-3">
      <div class="flex items-center justify-between gap-1">
        <span class="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted">
          {props.icon}
          {props.label}
        </span>
        <Show when={props.onExplain && props.explainLabel}>
          <InfoHint label={props.explainLabel!} onClick={() => props.onExplain!()} />
        </Show>
      </div>
      <div class="num mt-1 truncate text-sm font-semibold text-text">{props.value}</div>
      <div class="num mt-0.5 truncate text-[11px] text-muted">{props.sub}</div>
    </div>
  );
}

function DeepLink(props: { readonly label: string; readonly onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={() => props.onClick()}
      class="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full bg-surface-calm px-3 py-1.5 font-medium text-text-secondary transition hover:bg-accent-soft hover:text-accent-bright"
    >
      {props.label}
      <ArrowRight class="h-3 w-3" />
    </button>
  );
}
