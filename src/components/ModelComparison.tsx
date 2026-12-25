import { createMemo, createSignal, For, Show } from "solid-js";
import { type ChartSeries, WeatherSvgChart } from "@/components/charts/SvgCharts";
import { GitCompare } from "@/components/ui/Icons";
import {
  Badge,
  InfoHint,
  SegmentedControl,
  Skeleton,
  useChartTheme,
} from "@/components/ui/Primitives";
import type { ModelsApiResponse } from "@/lib/types/dashboard";
import type { ModelSummaryRow } from "@/lib/types/weather";
import { convertTempFromF, formatTemp, type TempUnit, useTempUnit } from "@/lib/units-preference";
import { formatHourTick } from "@/services/domain/forecast-utils";

type ModelChartVar = "temp" | "snow" | "precip";
type StormHorizon = "96h" | "72h" | "48h";

interface ModelComparisonProps {
  readonly modelsData: ModelsApiResponse | null;
  readonly loading: boolean;
  readonly onExplain?: () => void;
}

const MODEL_STYLE: Record<
  string,
  {
    readonly dot: string;
    readonly key: "accent" | "rose" | "sage" | "amber" | "violet";
  }
> = {
  ncep_nbm_conus: { dot: "bg-accent", key: "accent" },
  ncep_hrrr_conus: { dot: "bg-rose", key: "rose" },
  gfs_seamless: { dot: "bg-sage", key: "sage" },
  ecmwf_ifs025: { dot: "bg-amber", key: "amber" },
  icon_seamless: { dot: "bg-violet", key: "violet" },
};

const modelDotClass = (id: string) => MODEL_STYLE[id]?.dot ?? "bg-muted";

function formatModelQpf(qpfIn: number | null): string {
  if (qpfIn === null) return "—";
  if (qpfIn < 0.005) return "Dry";
  return `${qpfIn.toFixed(2)}"`;
}

const formatModelSnow = (v: number | null) => (v === null ? "—" : `${v.toFixed(1)}"`);
const formatTempRange = (min: number | null, max: number | null, sep: string, unit: TempUnit) =>
  min !== null && max !== null ? `${formatTemp(min, unit)}${sep}${formatTemp(max, unit)}` : "—";
const maxModelSnow = (m: ModelSummaryRow) =>
  Math.max(m.snow24hIn ?? 0, m.snow48hIn ?? 0, m.snow72hIn ?? 0, m.snow96hIn ?? 0);
const getHorizonQpf = (m: ModelSummaryRow, h: StormHorizon) =>
  h === "96h" ? (m.qpf96hIn ?? null) : h === "72h" ? (m.qpf72hIn ?? null) : m.qpf48hIn;
const getHorizonSnow = (m: ModelSummaryRow, h: StormHorizon) =>
  h === "96h" ? (m.snow96hIn ?? null) : h === "72h" ? (m.snow72hIn ?? null) : m.snow48hIn;

function buildCumulativeSnowValues(
  hourlySnow: readonly (number | null)[] | undefined,
  length: number
): (number | null)[] {
  let running = 0;
  return Array.from({ length }, (_, i) => {
    const v = hourlySnow?.[i];
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    running += Math.max(0, v);
    return Number(running.toFixed(2));
  });
}

const fmtCleanSnow = (v: number) =>
  Math.abs(v - Math.round(v)) < 0.05 ? `${Math.round(v)}` : v.toFixed(1);

export function buildModelComparisonChartData(
  modelsData: ModelsApiResponse | null,
  chartVar: ModelChartVar,
  getColor: (modelId: string) => string,
  unit: TempUnit = "F"
): { labels: string[]; series: ChartSeries[] } {
  if (!modelsData) return { labels: [], series: [] };
  const labels = modelsData.times.map((t) => formatHourTick(t, true));
  const series: ChartSeries[] = modelsData.models
    .filter((m) => m.status === "ok")
    .map((m) =>
      chartVar === "snow"
        ? {
            id: m.modelId,
            label: m.label,
            color: getColor(m.modelId),
            strokeWidth: 2,
            unit: '"',
            values: buildCumulativeSnowValues(m.hourlySnowIn, modelsData.times.length),
            formatValue: (v) => `${fmtCleanSnow(v)}"`,
          }
        : {
            id: m.modelId,
            label: m.label,
            color: getColor(m.modelId),
            strokeWidth: 1.9,
            unit: chartVar === "temp" ? "°" : '"/hr',
            values: modelsData.times.map((_, idx) =>
              chartVar === "temp"
                ? convertTempFromF(m.hourlyTempF[idx] ?? null, unit)
                : (m.hourlyPrecipIn[idx] ?? null)
            ),
          }
    );
  return { labels, series };
}

function selectMobileHorizon(
  list: readonly ModelSummaryRow[],
  horizon: StormHorizon
): "24h" | StormHorizon {
  const max24Snow = Math.max(0, ...list.map((m) => m.snow24hIn ?? 0));
  const maxStormSnow = Math.max(0, ...list.map((m) => getHorizonSnow(m, horizon) ?? 0));
  if (max24Snow < 0.2 && maxStormSnow >= 0.5) return horizon;
  if (list.some((m) => (m.qpf24hIn ?? 0) >= 0.005 || (m.snow24hIn ?? 0) >= 0.1)) return "24h";
  const anyExt = list.some(
    (m) => (getHorizonQpf(m, horizon) ?? 0) >= 0.005 || (getHorizonSnow(m, horizon) ?? 0) >= 0.1
  );
  return anyExt ? horizon : "24h";
}

function formatMobileRight(m: ModelSummaryRow, horizon: "24h" | StormHorizon, hasSnow: boolean) {
  const is24 = horizon === "24h";
  const qpf = is24 ? m.qpf24hIn : getHorizonQpf(m, horizon);
  const snow = is24 ? m.snow24hIn : getHorizonSnow(m, horizon);
  if (!is24 && qpf === null && snow === null) {
    const h48 =
      (m.snow48hIn ?? 0) >= 0.1
        ? `48h: ${fmtCleanSnow(m.snow48hIn!)}" snow`
        : m.qpf48hIn !== null
          ? `48h: ${formatModelQpf(m.qpf48hIn)}`
          : null;
    return { primary: "—", secondary: h48, toneClass: "text-muted" };
  }
  const primary = formatModelQpf(qpf);
  if (hasSnow && (snow ?? 0) >= 0.1) {
    return {
      primary: `${fmtCleanSnow(snow!)}" snow`,
      secondary: is24 ? primary : `${primary} · ${horizon}`,
      toneClass: "text-teal-bright",
    };
  }
  const toneClass = primary === "—" ? "text-muted" : "text-text";
  return { primary, secondary: is24 ? null : horizon, toneClass };
}

function MobileModelList(props: {
  readonly models: readonly ModelSummaryRow[];
  readonly horizon: "24h" | StormHorizon;
  readonly hasSnow: boolean;
  readonly unit: TempUnit;
}) {
  return (
    <div class="num divide-y divide-border/50 sm:hidden">
      <For each={props.models}>
        {(m) => {
          const r = () => formatMobileRight(m, props.horizon, props.hasSnow);
          return (
            <div class="flex items-center justify-between gap-3 py-2.5 text-xs">
              <div class="min-w-0">
                <div class="flex items-center gap-2 font-semibold text-text">
                  <span
                    class={["h-2 w-2 shrink-0 rounded-full", modelDotClass(m.modelId)]}
                    aria-hidden="true"
                  />
                  <span class="truncate">{m.label}</span>
                  <Show when={m.status === "degraded"}>
                    <Badge tone="amber" class="px-1.5 py-0 text-[11px]">
                      N/A
                    </Badge>
                  </Show>
                </div>
                <div class="mt-0.5 text-[11px] text-muted">
                  {formatTempRange(m.minTemp24hF, m.maxTemp24hF, "–", props.unit)}
                  {m.maxGust24hMph !== null && m.maxGust24hMph >= 15
                    ? ` · Gusts ${Math.round(m.maxGust24hMph)} mph`
                    : ""}
                </div>
              </div>
              <div class="shrink-0 text-right">
                <div class={["font-semibold", r().toneClass]}>{r().primary}</div>
                <Show when={r().secondary}>
                  {(sec) => <div class="text-[11px] text-muted">{sec()}</div>}
                </Show>
              </div>
            </div>
          );
        }}
      </For>
    </div>
  );
}

function DesktopModelTable(props: {
  readonly models: readonly ModelSummaryRow[];
  readonly extendedHorizon: "96h" | "72h" | null;
  readonly hasSnow: boolean;
  readonly hasCape: boolean;
  readonly unit: TempUnit;
}) {
  return (
    <div class="hidden overflow-x-auto sm:block">
      <table class="num w-full text-left text-xs">
        <thead>
          <tr class="border-b border-border/60 text-xs text-muted">
            <th class="pb-2 pr-3 font-medium">Model</th>
            <th class="px-2 pb-2 text-right font-medium">24h Precip</th>
            <th class="px-2 pb-2 text-right font-medium">48h Precip</th>
            <Show when={props.extendedHorizon}>
              {(h) => <th class="px-2 pb-2 text-right font-medium">{h()} Precip</th>}
            </Show>
            <Show when={props.hasSnow}>
              <th class="px-2 pb-2 text-right font-medium">
                {props.extendedHorizon ? "48h Snow" : "24h Snow"}
              </th>
              <th class="px-2 pb-2 text-right font-medium">
                {props.extendedHorizon ? `${props.extendedHorizon} Snow` : "48h Snow"}
              </th>
            </Show>
            <th class="px-2 pb-2 text-right font-medium">Low / High</th>
            <th class="px-2 pb-2 text-right font-medium">Max Gust</th>
            <Show when={props.hasCape}>
              <th class="pb-2 pl-2 text-right font-medium">CAPE (J/kg)</th>
            </Show>
          </tr>
        </thead>
        <tbody class="divide-y divide-border/50">
          <For each={props.models}>
            {(m) => (
              <tr class="transition-colors hover:bg-surface-calm/70">
                <td class="py-2.5 pr-3 font-medium text-text">
                  <span class="inline-flex items-center gap-2">
                    <span
                      class={["h-2 w-2 rounded-full", modelDotClass(m.modelId)]}
                      aria-hidden="true"
                    />
                    {m.label}
                    <Show when={m.status === "degraded"}>
                      <Badge tone="amber" class="px-1.5 py-0 text-[11px]">
                        N/A
                      </Badge>
                    </Show>
                  </span>
                </td>
                <td class="px-2 py-2.5 text-right text-text">{formatModelQpf(m.qpf24hIn)}</td>
                <td class="px-2 py-2.5 text-right text-text-secondary">
                  {formatModelQpf(m.qpf48hIn)}
                </td>
                <Show when={props.extendedHorizon}>
                  {(h) => (
                    <td class="px-2 py-2.5 text-right text-text">
                      {formatModelQpf(getHorizonQpf(m, h()))}
                    </td>
                  )}
                </Show>
                <Show when={props.hasSnow}>
                  <td class="px-2 py-2.5 text-right text-teal">
                    {formatModelSnow(props.extendedHorizon ? m.snow48hIn : m.snow24hIn)}
                  </td>
                  <td class="px-2 py-2.5 text-right font-semibold text-teal-bright">
                    {formatModelSnow(
                      props.extendedHorizon ? getHorizonSnow(m, props.extendedHorizon) : m.snow48hIn
                    )}
                  </td>
                </Show>
                <td class="px-2 py-2.5 text-right text-text-secondary">
                  {formatTempRange(m.minTemp24hF, m.maxTemp24hF, " / ", props.unit)}
                </td>
                <td class="px-2 py-2.5 text-right text-amber-bright">
                  {m.maxGust24hMph !== null ? `${Math.round(m.maxGust24hMph)} mph` : "—"}
                </td>
                <Show when={props.hasCape}>
                  <td class="py-2.5 pl-2 text-right text-text-secondary">
                    {m.peakCape24hJKg !== null ? m.peakCape24hJKg.toLocaleString() : "—"}
                  </td>
                </Show>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
}

type ChartOpt = { readonly value: ModelChartVar; readonly label: string };
const BASE_CHART_OPTS: readonly ChartOpt[] = [
  { value: "temp", label: "Temp" },
  { value: "precip", label: "Precip" },
];
const SNOW_CHART_OPTS: readonly ChartOpt[] = [
  BASE_CHART_OPTS[0]!,
  { value: "snow", label: "Snow" },
  BASE_CHART_OPTS[1]!,
];

export function ModelComparison(props: ModelComparisonProps) {
  const tempUnit = useTempUnit();
  const [userChartVar, setUserChartVar] = createSignal<ModelChartVar | null>(null);
  const getChartTheme = useChartTheme();
  const modelColor = (id: string) => {
    const key = MODEL_STYLE[id]?.key;
    return key ? getChartTheme()[key] : getChartTheme().muted;
  };
  const models = () => props.modelsData?.models ?? [];
  const extendedHorizon = createMemo<"96h" | "72h" | null>(() =>
    models().some((m) => m.qpf96hIn != null)
      ? "96h"
      : models().some((m) => m.qpf72hIn != null)
        ? "72h"
        : null
  );
  const hasSnow = createMemo(() => models().some((m) => maxModelSnow(m) > 0));
  const hasHourlySnow = createMemo(() =>
    models().some((m) => m.status === "ok" && (m.hourlySnowIn ?? []).some((v) => (v ?? 0) > 0))
  );
  const activeChartVar = (): ModelChartVar => {
    const chosen = userChartVar();
    if (chosen === "snow" && !hasHourlySnow()) return "temp";
    if (chosen !== null) return chosen;
    const majorSnow = models().some((m) => m.status === "ok" && maxModelSnow(m) >= 1);
    return hasHourlySnow() && majorSnow ? "snow" : "temp";
  };
  const mobileHorizon = createMemo(() => selectMobileHorizon(models(), extendedHorizon() ?? "48h"));
  const chartData = createMemo(() =>
    buildModelComparisonChartData(props.modelsData, activeChartVar(), modelColor, tempUnit.unit())
  );
  const hasChart = () => chartData().labels.length > 0 && chartData().series.length > 0;
  const hasCape = createMemo(() => models().some((m) => (m.peakCape24hJKg ?? 0) >= 500));

  return (
    <Show
      when={!(props.loading && !props.modelsData)}
      fallback={
        <section
          role="status"
          aria-label="Loading model comparison"
          class="space-y-4 border-t border-border/60 pt-7 sm:pt-8"
        >
          <div class="flex flex-wrap items-center justify-between gap-3">
            <Skeleton class="h-6 w-44 max-w-full rounded-lg" />
            <Skeleton class="h-9 w-36 rounded-full" />
          </div>
          <div class="space-y-2">
            <For each={[0, 1, 2, 3, 4]}>{() => <Skeleton class="h-10 w-full rounded-xl" />}</For>
          </div>
          <Skeleton class="h-56 w-full rounded-2xl" />
        </section>
      }
    >
      <section class="space-y-4 border-t border-border/60 pt-7 sm:pt-8">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <GitCompare class="h-4 w-4 shrink-0 text-violet-bright" />
            <h2 class="font-display text-lg font-semibold tracking-tight text-text">
              Model Comparison
            </h2>
            <Show when={props.onExplain}>
              <InfoHint
                label="How NBM, HRRR, GFS, ECMWF, and ICON differ"
                onClick={() => props.onExplain!()}
              />
            </Show>
          </div>
          <Show when={hasChart()}>
            <SegmentedControl
              value={activeChartVar()}
              onChange={setUserChartVar}
              ariaLabel="Model comparison metric"
              options={hasHourlySnow() ? SNOW_CHART_OPTS : BASE_CHART_OPTS}
            />
          </Show>
        </div>

        <Show
          when={models().length > 0}
          fallback={<p class="text-xs text-muted">Model comparison unavailable.</p>}
        >
          <MobileModelList
            models={models()}
            horizon={mobileHorizon()}
            hasSnow={hasSnow()}
            unit={tempUnit.unit()}
          />
          <DesktopModelTable
            models={models()}
            extendedHorizon={extendedHorizon()}
            hasSnow={hasSnow()}
            hasCape={hasCape()}
            unit={tempUnit.unit()}
          />
          <Show when={hasChart()}>
            <WeatherSvgChart
              ariaLabel={`Model comparison ${activeChartVar()} chart`}
              labels={chartData().labels}
              series={chartData().series}
              yUnit={
                activeChartVar() === "temp" ? "°" : activeChartVar() === "precip" ? '"/hr' : '"'
              }
              yMin={activeChartVar() !== "temp" ? 0 : undefined}
              height={220}
            />
          </Show>
        </Show>
      </section>
    </Show>
  );
}
