import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { Clock, Droplets, GitCompare, Sunset, Wind } from "@/components/ui/Icons";
import { InfoHint, Skeleton } from "@/components/ui/Primitives";
import type { LocationConfig } from "@/lib/config/locations";
import {
  type ForecastApiResponse,
  formatClockTime,
  isTimestampStale,
  type ObservationsApiResponse,
} from "@/lib/types/dashboard";
import type { SemanticTone } from "@/lib/types/weather";
import { degToCompass16, formatLocalTimeHm } from "@/services/domain/forecast-utils";
import type {
  ModelConsensusSummary,
  WeatherNuanceSnapshot,
} from "@/services/domain/nuance-synthesis";
import { selectCurrentHourlyPoint } from "@/services/domain/time-window";
import { describeWmoCode } from "@/services/domain/wmo-codes";
import { WeatherIcon } from "./WeatherIcon";

interface TodayHeroCardProps {
  readonly location: LocationConfig;
  readonly observations: ObservationsApiResponse | null;
  readonly forecast: ForecastApiResponse | null;
  readonly nuance: WeatherNuanceSnapshot;
  readonly loading: boolean;
  readonly onExplainPop: () => void;
  readonly onExplainDewPoint: () => void;
  readonly onExplainModels: () => void;
}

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
  if (
    s.includes("mostly clear") ||
    s.includes("clear") ||
    s.includes("fair") ||
    s.includes("sunny")
  ) {
    return 0;
  }
  return null;
}

function formatWindDisplay(windMph: number | null, windDirDeg: number | null): string {
  if (windMph === null) return "—";
  const speed = Math.round(windMph);
  if (speed === 0) return "Calm";
  const dir = windDirDeg !== null ? degToCompass16(windDirDeg) : null;
  return dir && dir !== "—" ? `${dir} ${speed} mph` : `${speed} mph`;
}

function formatWindSub(windMph: number | null, gustMph: number | null): string | null {
  if (gustMph === null) return null;
  if (windMph !== null && gustMph <= windMph + 3) return null;
  return `Gusts ${Math.round(gustMph)} mph`;
}

function formatConfidenceValue(mc: ModelConsensusSummary, loading: boolean): string {
  if (mc.activeCount === 0) return loading ? "Loading" : "—";
  if (mc.label === "High agreement") return "High";
  if (mc.label === "Low agreement") return "Low";
  return mc.label;
}

function formatModelSpreadSub(mc: ModelConsensusSummary): string | null {
  if (mc.activeCount < 2) return null;
  const hasQpf = mc.qpfSpreadIn !== null && mc.qpfSpreadIn >= 0.1;
  if (mc.tempSpreadF !== null && !hasQpf) {
    const rounded = Math.round(mc.tempSpreadF);
    if (rounded === 0) return "Models agree on high";
    if (mc.label === "Low agreement") return `Models ${rounded}° apart`;
    return `Models within ${rounded}°`;
  }
  const parts: string[] = [];
  if (mc.tempSpreadF !== null) parts.push(`${Math.round(mc.tempSpreadF)}°`);
  if (hasQpf) parts.push(`${mc.qpfSpreadIn!.toFixed(2)}"`);
  return parts.length > 0 ? `${parts.join(" · ")} spread` : null;
}

function TodayHeroSkeleton() {
  return (
    <section role="status" aria-label="Loading current conditions" class="space-y-5">
      <div class="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
        <div class="space-y-2.5 lg:col-span-5">
          <div class="flex items-center gap-4">
            <Skeleton class="h-16 w-16 shrink-0 rounded-2xl" />
            <div class="space-y-2">
              <Skeleton class="h-12 w-32 rounded-xl" />
              <Skeleton variant="text" class="w-40" />
            </div>
          </div>
        </div>
        <div class="tonal-panel flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5 lg:col-span-7">
          <Skeleton variant="circle" class="h-24 w-24 shrink-0" />
          <div class="min-w-0 flex-1 space-y-2.5">
            <Skeleton class="h-5 w-3/4 rounded-md" />
            <Skeleton variant="text" lines={2} />
          </div>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <For each={[0, 1, 2, 3]}>{() => <Skeleton class="h-[72px] w-full rounded-[14px]" />}</For>
      </div>
    </section>
  );
}

function PrecipAgreementPanel(props: {
  readonly agreementPct: number | null;
  readonly decisionTone: SemanticTone;
  readonly headline: string;
  readonly detail: string;
  readonly onExplainPop: () => void;
}) {
  const r = 42;
  const circ = 2 * Math.PI * r;
  const dashOffset = () => {
    const pct = props.agreementPct ?? 0;
    return circ * (1 - Math.max(0, Math.min(100, pct)) / 100);
  };

  return (
    <div class="tonal-panel flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5 lg:col-span-7">
      <button
        type="button"
        onClick={() => props.onExplainPop()}
        class="group relative flex h-24 w-24 shrink-0 cursor-pointer items-center justify-center self-start sm:self-center"
        aria-label="Explain precipitation agreement ring"
      >
        <svg viewBox="0 0 100 100" aria-hidden="true" class="h-24 w-24 -rotate-90">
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
            stroke={RING_STROKE[props.decisionTone]}
            stroke-width="7"
            stroke-linecap="round"
            stroke-dasharray={String(circ)}
            stroke-dashoffset={String(dashOffset())}
            class="transition-all duration-500 motion-reduce:transition-none"
          />
        </svg>
        <div class="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span class="num font-display text-xl font-semibold text-text">
            {props.agreementPct !== null ? `${props.agreementPct}%` : "—"}
          </span>
          <span class="text-[11px] font-medium text-muted">Precip</span>
        </div>
      </button>

      <div class="min-w-0 flex-1 space-y-1">
        <h2 class="font-display text-lg font-semibold leading-snug tracking-tight text-text">
          {props.headline}
        </h2>
        <Show when={props.detail}>
          {(detail) => <p class="text-xs leading-relaxed text-text-secondary">{detail()}</p>}
        </Show>
      </div>
    </div>
  );
}

export function TodayHeroCard(props: TodayHeroCardProps) {
  const primaryObs = () =>
    props.observations?.observations.find((o) => o.role === "primary") ??
    props.observations?.observations[0] ??
    null;
  const todayDaily = () => props.forecast?.daily[0] ?? null;
  const nowHourly = () =>
    selectCurrentHourlyPoint(props.forecast?.hourly ?? [], {
      timezone: props.forecast?.timezone ?? props.location.timezone,
    });

  const tempF = () => primaryObs()?.tempF ?? nowHourly()?.tempF ?? null;
  const feelsF = () => nowHourly()?.feelsLikeF ?? null;
  const windMph = () => primaryObs()?.windMph ?? nowHourly()?.windMph ?? null;
  const gustMph = () =>
    primaryObs()?.windGustMph ??
    props.observations?.spread.maxGustMph ??
    nowHourly()?.windGustMph ??
    null;
  const windDirDeg = () => primaryObs()?.windDirDeg ?? nowHourly()?.windDirDeg ?? null;
  const wmoCode = () =>
    nowHourly()?.weatherCode ??
    todayDaily()?.weatherCode ??
    inferWmoFromDescription(primaryObs()?.textDescription);
  const conditionLabel = () => {
    const desc = primaryObs()?.textDescription;
    if (desc && desc !== "—") return desc;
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

  const timingSub = () => {
    const pt = props.nuance.precipTiming;
    if (pt.peakProbPct === null || (!pt.hasWetWindow && pt.peakProbPct < 10)) {
      return null;
    }
    return `Peak ${pt.peakProbPct}%`;
  };
  const hasWetTiming = () => props.nuance.precipTiming.hasWetWindow;
  const showSunsetTile = () => !hasWetTiming() && Boolean(todayDaily()?.sunset);
  const hasFirstTile = () => hasWetTiming() || showSunsetTile();
  const headlineText = () =>
    !props.loading && !props.nuance.deconstruction
      ? "Outlook unavailable"
      : props.nuance.decisionHeadline;
  const detailText = () =>
    !props.loading && !props.nuance.deconstruction ? "" : props.nuance.decisionDetail;

  return (
    <Show
      when={!(props.loading && !props.observations && !props.forecast)}
      fallback={<TodayHeroSkeleton />}
    >
      <section class="space-y-5">
        <Show when={staleObservedAt()}>
          {(ts) => (
            <div class="flex justify-end">
              <span class="num text-[11px] text-muted">
                Observed {formatClockTime(ts(), props.location.timezone)}
              </span>
            </div>
          )}
        </Show>

        <div class="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
          <div class="space-y-2.5 lg:col-span-5">
            <div class="flex items-center gap-4">
              <div class="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-surface-calm">
                <WeatherIcon code={wmoCode()} isDay={nowHourly()?.isDay ?? true} class="h-9 w-9" />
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
                  {showFeelsLike() ? ` · Feels like ${Math.round(feelsF()!)}°` : ""}
                </p>
              </div>
            </div>
          </div>

          <PrecipAgreementPanel
            agreementPct={props.nuance.agreementPct}
            decisionTone={props.nuance.decisionTone}
            headline={headlineText()}
            detail={detailText()}
            onExplainPop={props.onExplainPop}
          />
        </div>

        <div
          class={[
            "grid gap-2.5",
            hasFirstTile() ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-1 sm:grid-cols-3",
          ]}
        >
          <Show when={hasWetTiming()}>
            <NuanceTile
              icon={<Clock class="h-3.5 w-3.5 text-accent-bright" />}
              label="Precip Timing"
              value={props.nuance.precipTiming.windowLabel ?? "—"}
              sub={timingSub()}
            />
          </Show>
          <Show when={showSunsetTile()}>
            <NuanceTile
              icon={<Sunset class="h-3.5 w-3.5 text-amber-bright" />}
              label="Sunset"
              value={formatLocalTimeHm(todayDaily()?.sunset)}
              sub={
                todayDaily()?.sunrise ? `Sunrise ${formatLocalTimeHm(todayDaily()?.sunrise)}` : null
              }
            />
          </Show>
          <NuanceTile
            icon={<Droplets class="h-3.5 w-3.5 text-teal-bright" />}
            label="Dew Point"
            value={
              props.nuance.dewPointComfort.dewpointF !== null
                ? `${props.nuance.dewPointComfort.dewpointF}°`
                : "—"
            }
            sub={props.nuance.dewPointComfort.label || null}
            onExplain={props.onExplainDewPoint}
            explainLabel="Why dew point beats relative humidity"
          />
          <NuanceTile
            icon={<Wind class="h-3.5 w-3.5 text-sage-bright" />}
            label="Wind"
            value={formatWindDisplay(windMph(), windDirDeg())}
            sub={formatWindSub(windMph(), gustMph())}
          />
          <NuanceTile
            icon={<GitCompare class="h-3.5 w-3.5 text-violet-bright" />}
            label="Confidence"
            value={formatConfidenceValue(props.nuance.modelConsensus, props.loading)}
            sub={formatModelSpreadSub(props.nuance.modelConsensus)}
            onExplain={props.onExplainModels}
            explainLabel="How forecast confidence works"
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
  readonly sub?: string | null;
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
      <Show when={props.sub}>
        {(s) => <div class="num mt-0.5 truncate text-[11px] text-muted">{s()}</div>}
      </Show>
    </div>
  );
}
