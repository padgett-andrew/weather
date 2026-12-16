import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, For, Show } from "solid-js";
import { Activity, CloudRain, TrendingDown, TrendingUp, Zap } from "@/components/ui/Icons";
import { Badge, InfoHint, SegmentedControl, Skeleton, type SemanticTone } from "@/components/ui/Primitives";
import type { EnsembleApiResponse, ModelsApiResponse } from "@/lib/types/dashboard";
import { deconstructPop } from "@/services/pop-deconstruct";

interface WhyForecastCardProps {
  readonly ensemble: EnsembleApiResponse | null;
  readonly models: ModelsApiResponse | null;
  readonly loading: boolean;
  readonly onExplain?: () => void;
}

type HorizonKey = "h24" | "h48" | "h72";

const REGIME_LABELS: Record<string, { label: string; tone: SemanticTone }> = {
  dry: { label: "Dry / Subsidence", tone: "sage" },
  "convective-popups": { label: "Diurnal / Scattered Convective", tone: "amber" },
  "organized-convective": { label: "Organized Convective / MCS", tone: "rose" },
  "mixed-frontal": { label: "Mixed Frontal / Showery", tone: "accent" },
  "stratiform-synoptic": { label: "Stratiform / Synoptic System", tone: "violet" },
  unknown: { label: "Analyzing Regime", tone: "neutral" },
};

export function WhyForecastCard(props: WhyForecastCardProps) {
  const [horizon, setHorizon] = createSignal<HorizonKey>("h24");

  const activeWindow = () => props.ensemble?.windows[horizon()] ?? null;

  const deconstruction = createMemo(() => {
    if (!props.ensemble) return null;
    const ps = props.models?.primarySeries;
    return deconstructPop({
      window24h: props.ensemble.windows.h24,
      rainMm: ps?.rainMm ?? [],
      showersMm: ps?.showersMm ?? [],
      capeJKg: ps?.capeJKg ?? [],
      pressureMslHpa: ps?.pressureMslHpa ?? [],
    });
  });

  const regimeBadge = () =>
    REGIME_LABELS[deconstruction()?.regime ?? "unknown"] ?? REGIME_LABELS.unknown!;
  const agreement = () => activeWindow()?.agreementPct;

  return (
    <Show
      when={!(props.loading && !props.ensemble)}
      fallback={
        <section
          role="status"
          aria-label="Loading precipitation breakdown"
          class="space-y-4 border-t border-border/60 pt-7 sm:pt-8"
        >
          <div class="flex flex-wrap items-center justify-between gap-2.5">
            <Skeleton class="h-6 w-44 rounded-lg" />
            <Skeleton class="h-9 w-36 rounded-full" />
          </div>
          <Skeleton variant="text" lines={2} class="max-w-2xl" />
          <Skeleton class="h-2 w-full rounded-full" />
          <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <For each={[0, 1, 2, 3]}>
              {() => <Skeleton class="h-[74px] w-full rounded-[14px]" />}
            </For>
          </div>
        </section>
      }
    >
      <section class="flex flex-col justify-between border-t border-border/60 pt-7 sm:pt-8">
        <div>
          <div class="flex flex-wrap items-center justify-between gap-2.5">
            <div class="flex items-center gap-2">
              <CloudRain class="h-4 w-4 text-accent-bright" />
              <h2 class="font-display text-lg font-semibold tracking-tight text-text">
                Why This Forecast?
              </h2>
              <Show when={props.onExplain}>
                <InfoHint
                  label="Explain ensemble agreement vs. conditional intensity"
                  onClick={() => props.onExplain!()}
                />
              </Show>
            </div>

            <SegmentedControl
              value={horizon()}
              onChange={setHorizon}
              ariaLabel="Precipitation deconstruction horizon"
              options={[
                { value: "h24", label: "24h" },
                { value: "h48", label: "48h" },
                { value: "h72", label: "72h" },
              ]}
            />
          </div>

          <div class="mt-3 flex flex-wrap items-center gap-2">
            <h3 class="text-sm font-semibold text-text">
              {deconstruction()?.headline ?? "Loading ensemble breakdown..."}
            </h3>
            <Badge tone={regimeBadge().tone}>{regimeBadge().label}</Badge>
          </div>

          <p class="mt-1.5 text-sm leading-relaxed text-text-secondary">
            {deconstruction()?.detail ??
              "Comparing GEFS, ECMWF, and ICON individual members to separate probability of occurrence from conditional intensity."}
          </p>

          <div class="mt-4">
            <div class="flex items-baseline justify-between gap-2 text-xs">
              <span class="min-w-0 text-muted">
                Ensemble Member Agreement ({horizon().slice(1)}h ≥ 0.01&quot;)
              </span>
              <span class="num shrink-0 whitespace-nowrap font-semibold text-accent-bright">
                {agreement() !== null && agreement() !== undefined ? `${agreement()}%` : "—"}{" "}
                <span class="font-normal text-muted">
                  ({activeWindow()?.wetMembers ?? 0}/{activeWindow()?.validMembers ?? 0} members)
                </span>
              </span>
            </div>
            <div class="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-calm">
              <div
                class="h-full rounded-full bg-accent transition-all duration-500 motion-reduce:transition-none"
                style={{ width: `${agreement() ?? 0}%` }}
              />
            </div>
          </div>

          <div class="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <MetricTile
              label="Unconditional QPF"
              value={
                activeWindow()?.qpfIn.p50 !== null && activeWindow()?.qpfIn.p50 !== undefined
                  ? `${activeWindow()!.qpfIn.p50!.toFixed(2)}"`
                  : "—"
              }
              sub={`P10 ${activeWindow()?.qpfIn.p10?.toFixed(2) ?? "—"} · P90 ${activeWindow()?.qpfIn.p90?.toFixed(2) ?? "—"}`}
            />
            <MetricTile
              label="If It Hits (Wet P50)"
              value={
                activeWindow()?.conditionalQpfIn.p50 !== null &&
                activeWindow()?.conditionalQpfIn.p50 !== undefined
                  ? `${activeWindow()!.conditionalQpfIn.p50!.toFixed(2)}"`
                  : "Dry"
              }
              sub={`Wet P90: ${activeWindow()?.conditionalQpfIn.p90?.toFixed(2) ?? "—"}"`}
              accent="text-accent-bright"
            />
            <MetricTile
              label="Convective / CAPE"
              value={
                deconstruction()?.peakCapeJKg !== null &&
                deconstruction()?.peakCapeJKg !== undefined
                  ? `${deconstruction()!.peakCapeJKg} J/kg`
                  : "—"
              }
              sub={
                deconstruction()?.convectiveSharePct !== null &&
                deconstruction()?.convectiveSharePct !== undefined
                  ? `${deconstruction()!.convectiveSharePct}% showery`
                  : "No precip split"
              }
              icon={<Zap class="h-3 w-3 text-amber-bright" />}
            />
            <MetricTile
              label="6h MSLP Trend"
              value={
                deconstruction()?.pressureDelta6hHpa !== null &&
                deconstruction()?.pressureDelta6hHpa !== undefined
                  ? `${deconstruction()!.pressureDelta6hHpa! > 0 ? "+" : ""}${deconstruction()!.pressureDelta6hHpa} hPa`
                  : "—"
              }
              sub={deconstruction()?.pressureTrend.replace("-", " ") ?? "unknown"}
              icon={
                (deconstruction()?.pressureDelta6hHpa ?? 0) < 0 ? (
                  <TrendingDown class="h-3 w-3 text-rose-bright" />
                ) : (deconstruction()?.pressureDelta6hHpa ?? 0) > 0 ? (
                  <TrendingUp class="h-3 w-3 text-sage-bright" />
                ) : (
                  <Activity class="h-3 w-3 text-muted" />
                )
              }
            />
          </div>
        </div>

        <Show when={props.ensemble}>
          {(ens) => (
            <div class="num mt-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
              <span>
                Suites: GEFS ({ens().modelCounts.gfs_seamless ?? 0}) · ECMWF (
                {ens().modelCounts.ecmwf_ifs025 ?? 0}) · ICON ({ens().modelCounts.icon_seamless ?? 0}
                )
              </span>
              <span>Total {ens().totalMembers} members</span>
            </div>
          )}
        </Show>
      </section>
    </Show>
  );
}

function MetricTile(props: {
  readonly label: string;
  readonly value: string;
  readonly sub: string;
  readonly accent?: string;
  readonly icon?: JSX.Element;
}) {
  return (
    <div class="tonal-tile px-3.5 py-3">
      <div class="flex items-center gap-1 text-[11px] text-muted">
        {props.icon}
        <span class="truncate">{props.label}</span>
      </div>
      <div class={`num mt-1 text-sm font-semibold ${props.accent ?? "text-text"}`}>
        {props.value}
      </div>
      <div class="num mt-0.5 truncate text-[11px] text-muted">{props.sub}</div>
    </div>
  );
}
