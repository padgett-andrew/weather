"use client";

import {
  ArrowRight,
  Clock,
  Droplets,
  GitCompare,
  Wind,
} from "lucide-react";
import type { LocationConfig } from "@/lib/config/locations";
import {
  formatClockTime,
  type ClimateApiResponse,
  type ForecastApiResponse,
  type ObservationsApiResponse,
} from "@/lib/types/dashboard";
import type { WeatherNuanceSnapshot } from "@/services/nuance-synthesis";
import { degToCompass16 } from "@/services/forecast-utils";
import { describeWmoCode } from "@/services/wmo-codes";
import { Badge, InfoHint, type SemanticTone } from "@/components/ui/Primitives";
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
  accent: "var(--accent)",
  sage: "var(--sage)",
  teal: "var(--teal)",
  amber: "var(--amber)",
  violet: "var(--violet)",
  rose: "var(--rose)",
  neutral: "var(--muted)",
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
  if (s.includes("mostly clear") || s.includes("clear") || s.includes("fair") || s.includes("sunny")) return 0;
  return null;
}

export function TodayHeroCard({
  location,
  observations,
  forecast,
  climate,
  nuance,
  lastRefreshed,
  loading,
  onSelectTab,
  onExplainPop,
  onExplainDewPoint,
  onExplainModels,
}: TodayHeroCardProps) {
  const primaryObs =
    observations?.observations.find((o) => o.role === "primary") ??
    observations?.observations[0] ??
    null;
  const todayDaily = forecast?.daily[0] ?? null;
  const nowHourly = forecast?.hourly[0] ?? null;

  const tempF = primaryObs?.tempF ?? nowHourly?.tempF ?? null;
  const feelsF = nowHourly?.feelsLikeF ?? null;
  const windMph = primaryObs?.windMph ?? nowHourly?.windMph ?? null;
  const gustMph =
    primaryObs?.windGustMph ??
    observations?.spread.maxGustMph ??
    nowHourly?.windGustMph ??
    null;
  const windDir = degToCompass16(
    primaryObs?.windDirDeg ?? nowHourly?.windDirDeg ?? null
  );
  const wmoCode =
    nowHourly?.weatherCode ??
    todayDaily?.weatherCode ??
    inferWmoFromDescription(primaryObs?.textDescription);
  const conditionLabel =
    primaryObs?.textDescription && primaryObs.textDescription !== "—"
      ? primaryObs.textDescription
      : describeWmoCode(wmoCode, nowHourly?.isDay ?? true).label;

  const pct = nuance.agreementPct ?? 0;
  const r = 42;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - Math.max(0, Math.min(100, pct)) / 100);
  const regime =
    REGIME_TEXT[nuance.deconstruction?.regime ?? "unknown"] ??
    REGIME_TEXT.unknown;

  if (loading && !observations && !forecast) {
    return (
      <section className="hero-card p-6 sm:p-7">
        <div className="h-44 animate-pulse rounded-2xl bg-surface-elevated/60" />
      </section>
    );
  }

  return (
    <section className="hero-card p-5 sm:p-7">
      {/* Top Context Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-text">
            {location.name}, {location.state}
          </span>
          <span aria-hidden="true">·</span>
          <span className="num">
            NWS {location.nwsOffice} / {location.nexradSite}
          </span>
          {nuance.climateDepartureF !== null && (
            <Badge
              tone={Math.abs(nuance.climateDepartureF) >= 12 ? "amber" : "neutral"}
              className="num"
            >
              {nuance.climateDepartureF > 0 ? "+" : ""}
              {nuance.climateDepartureF}° vs normal
            </Badge>
          )}
        </div>
        {lastRefreshed && (
          <span className="num text-[11px] text-muted">
            Observed {formatClockTime(primaryObs?.observedAt ?? lastRefreshed)}
          </span>
        )}
      </div>

      {/* Main Editorial Grid: Left = Live Temp & Comfort, Right = Beyond-30%-Rain Ring */}
      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
        {/* Left: Glanceable Current Sky */}
        <div className="space-y-3 lg:col-span-5">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-border bg-surface-calm">
              <WeatherIcon code={wmoCode} className="h-9 w-9" />
            </div>
            <div>
              <div className="flex items-baseline gap-2.5">
                <span className="num font-display text-5xl font-semibold tracking-tight text-text sm:text-6xl">
                  {tempF !== null ? `${Math.round(tempF)}°` : "—"}
                </span>
                {todayDaily && (
                  <span className="num text-sm text-text-secondary">
                    H {todayDaily.tempMaxF !== null ? `${Math.round(todayDaily.tempMaxF)}°` : "—"}{" "}
                    · L {todayDaily.tempMinF !== null ? `${Math.round(todayDaily.tempMinF)}°` : "—"}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-sm font-medium text-text-secondary">
                {conditionLabel}
                {feelsF !== null && tempF !== null && Math.abs(feelsF - tempF) >= 3
                  ? ` · Feels like ${Math.round(feelsF)}°`
                  : ""}
              </p>
            </div>
          </div>

          {climate?.climate.normalHighF !== null &&
            climate?.climate.normalHighF !== undefined && (
              <p className="num text-xs text-muted">
                {climate.climate.dateLabel} normal:{" "}
                {Math.round(climate.climate.normalHighF)}° /{" "}
                {climate.climate.normalLowF !== null
                  ? `${Math.round(climate.climate.normalLowF)}°F`
                  : "—"}
              </p>
            )}
        </div>

        {/* Right: Beyond "30% Chance of Rain" Nuance Ring + Plain-English Takeaway */}
        <div className="reflection-card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5 lg:col-span-7">
          <button
            type="button"
            onClick={onExplainPop}
            className="group relative flex h-24 w-24 shrink-0 cursor-pointer items-center justify-center self-start sm:self-center"
            aria-label="Explain precipitation agreement ring"
          >
            <svg viewBox="0 0 100 100" className="h-24 w-24 -rotate-90">
              <circle
                cx="50"
                cy="50"
                r={r}
                fill="none"
                stroke="var(--border-strong)"
                strokeWidth="7"
              />
              <circle
                cx="50"
                cy="50"
                r={r}
                fill="none"
                stroke={RING_STROKE[nuance.decisionTone]}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={dashOffset}
                className="transition-all duration-500"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="num font-display text-xl font-semibold text-text">
                {nuance.agreementPct !== null ? `${nuance.agreementPct}%` : "—"}
              </span>
              <span className="text-[10px] font-medium uppercase tracking-wide text-muted">
                Wet models
              </span>
            </div>
          </button>

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={regime.tone}>{regime.label}</Badge>
              {nuance.conditionalP50In !== null && (
                <Badge tone="accent" className="num">
                  If it hits: {nuance.conditionalP50In.toFixed(2)}&quot;
                  {nuance.conditionalP90In !== null
                    ? ` (P90 ${nuance.conditionalP90In.toFixed(2)}")`
                    : ""}
                </Badge>
              )}
              <InfoHint
                label="What does precipitation agreement vs. conditional rainfall mean?"
                onClick={onExplainPop}
              />
            </div>

            <h2 className="font-display text-lg font-semibold leading-snug tracking-tight text-text">
              {nuance.decisionHeadline}
            </h2>
            <p className="text-xs leading-relaxed text-text-secondary">
              {nuance.decisionDetail}
            </p>
          </div>
        </div>
      </div>

      {/* Bottom 4 Glanceable Nuance Tiles */}
      <div className="mt-5 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <NuanceTile
          icon={<Clock className="h-3.5 w-3.5 text-accent-bright" />}
          label="24h Timing"
          value={nuance.precipTiming.windowLabel ?? "Dry 24h"}
          sub={
            nuance.precipTiming.peakProbPct !== null
              ? `Peak hourly ${nuance.precipTiming.peakProbPct}%`
              : "No wet hours"
          }
        />
        <NuanceTile
          icon={<Droplets className="h-3.5 w-3.5 text-teal-bright" />}
          label="Dew Point"
          value={nuance.dewPointComfort.label}
          sub={
            nuance.dewPointComfort.dewpointF !== null
              ? `Dew point ${nuance.dewPointComfort.dewpointF}°F`
              : "Awaiting obs"
          }
          onExplain={onExplainDewPoint}
          explainLabel="Why dew point beats relative humidity"
        />
        <NuanceTile
          icon={<Wind className="h-3.5 w-3.5 text-sage-bright" />}
          label="Wind & Gusts"
          value={
            windMph !== null
              ? `${windDir} ${Math.round(windMph)} mph`
              : "Calm / —"
          }
          sub={
            gustMph !== null
              ? `Gusts up to ${Math.round(gustMph)} mph`
              : "Steady breeze"
          }
        />
        <NuanceTile
          icon={<GitCompare className="h-3.5 w-3.5 text-violet-bright" />}
          label="Model Consensus"
          value={
            nuance.modelConsensus.activeCount > 0
              ? nuance.modelConsensus.label
              : loading
                ? "Loading"
                : "Unavailable"
          }
          sub={
            nuance.modelConsensus.activeCount > 0
              ? `${nuance.modelConsensus.activeCount} NWP suites`
              : loading
                ? "Comparing NWP suites"
                : "NWP upstream rate-limited"
          }
          onExplain={onExplainModels}
          explainLabel="How multi-model consensus works"
        />
      </div>

      {/* Dumbbell Bridge: 1-Tap Jump to Deep Lab */}
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3.5 text-xs">
        <span className="text-muted">Dig deeper:</span>
        <DeepLink label="Live Radar & METARs" onClick={() => onSelectTab("radar")} />
        <DeepLink label="Ensemble & 5-Model Lab" onClick={() => onSelectTab("models")} />
        <DeepLink
          label={`NWS ${location.nwsOffice} Forecaster Notes`}
          onClick={() => onSelectTab("discussion")}
        />
      </div>
    </section>
  );
}

function NuanceTile({
  icon,
  label,
  value,
  sub,
  onExplain,
  explainLabel,
}: {
  readonly icon: React.ReactNode;
  readonly label: string;
  readonly value: string;
  readonly sub: string;
  readonly onExplain?: () => void;
  readonly explainLabel?: string;
}) {
  return (
    <div className="sanctuary-subcard px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-1">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted">
          {icon}
          {label}
        </span>
        {onExplain && explainLabel && (
          <InfoHint label={explainLabel} onClick={onExplain} />
        )}
      </div>
      <div className="num mt-1 truncate text-sm font-semibold text-text">
        {value}
      </div>
      <div className="num mt-0.5 truncate text-[11px] text-muted">{sub}</div>
    </div>
  );
}

function DeepLink({
  label,
  onClick,
}: {
  readonly label: string;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border bg-surface-elevated/80 px-3 py-1 font-medium text-text-secondary transition hover:border-accent/40 hover:bg-accent-soft hover:text-accent-bright"
    >
      {label}
      <ArrowRight className="h-3 w-3" />
    </button>
  );
}
