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
import { formatHourTick } from "@/services/domain/forecast-utils";

interface ModelComparisonProps {
  readonly modelsData: ModelsApiResponse | null;
  readonly loading: boolean;
  readonly onExplain?: () => void;
}

function formatModelQpf(qpfIn: number | null): string {
  if (qpfIn === null) return "—";
  if (qpfIn < 0.005) return "Dry";
  return `${qpfIn.toFixed(2)}"`;
}

export function buildModelComparisonChartData(
  modelsData: ModelsApiResponse | null,
  chartVar: "temp" | "precip",
  getColor: (modelId: string) => string
): { labels: string[]; series: ChartSeries[] } {
  if (!modelsData) return { labels: [], series: [] };
  const labels = modelsData.times.map((t) => formatHourTick(t, true));
  const okModels = modelsData.models.filter((m) => m.status === "ok");
  const series: ChartSeries[] = okModels.map((m) => ({
    id: m.modelId,
    label: m.label,
    color: getColor(m.modelId),
    strokeWidth: 1.9,
    unit: chartVar === "temp" ? "°" : '"',
    values: modelsData.times.map((_, idx) =>
      chartVar === "temp" ? (m.hourlyTempF[idx] ?? null) : (m.hourlyPrecipIn[idx] ?? null)
    ),
  }));
  return { labels, series };
}

const MODEL_DOT_CLASS: Record<string, string> = {
  ncep_nbm_conus: "bg-accent",
  ncep_hrrr_conus: "bg-rose",
  gfs_seamless: "bg-sage",
  ecmwf_ifs025: "bg-amber",
  icon_seamless: "bg-violet",
};

function modelDotClass(modelId: string): string {
  return MODEL_DOT_CLASS[modelId] ?? "bg-muted";
}

export function ModelComparison(props: ModelComparisonProps) {
  const [chartVar, setChartVar] = createSignal<"temp" | "precip">("temp");
  const getChartTheme = useChartTheme();

  const modelColor = (modelId: string) => {
    const ct = getChartTheme();
    const map: Record<string, string> = {
      ncep_nbm_conus: ct.accent,
      ncep_hrrr_conus: ct.rose,
      gfs_seamless: ct.sage,
      ecmwf_ifs025: ct.amber,
      icon_seamless: ct.violet,
    };
    return map[modelId] ?? ct.muted;
  };

  const chartData = createMemo(() =>
    buildModelComparisonChartData(props.modelsData, chartVar(), modelColor)
  );
  const labels = () => chartData().labels;
  const series = () => chartData().series;

  const hasSnow = createMemo(() =>
    (props.modelsData?.models ?? []).some((m) => (m.snow24hIn ?? 0) > 0 || (m.snow48hIn ?? 0) > 0)
  );
  const hasCape = createMemo(() =>
    (props.modelsData?.models ?? []).some((m) => (m.peakCape24hJKg ?? 0) >= 500)
  );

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

          <Show when={labels().length > 0 && series().length > 0}>
            <SegmentedControl
              value={chartVar()}
              onChange={setChartVar}
              ariaLabel="Model comparison metric"
              options={[
                { value: "temp", label: "Temp" },
                { value: "precip", label: "Precip" },
              ]}
            />
          </Show>
        </div>

        <Show
          when={(props.modelsData?.models.length ?? 0) > 0}
          fallback={<p class="text-xs text-muted">Model comparison unavailable.</p>}
        >
          {/* Mobile compact 24h comparison (zero horizontal scroll overflow) */}
          <div class="num divide-y divide-border/50 sm:hidden">
            <For each={props.modelsData?.models ?? []}>
              {(m) => (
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
                      {m.minTemp24hF !== null && m.maxTemp24hF !== null
                        ? `${Math.round(m.minTemp24hF)}°–${Math.round(m.maxTemp24hF)}°`
                        : "—"}
                      {m.maxGust24hMph !== null && m.maxGust24hMph >= 15
                        ? ` · Gusts ${Math.round(m.maxGust24hMph)} mph`
                        : ""}
                    </div>
                  </div>
                  <div class="shrink-0 text-right">
                    <div class="font-semibold text-text">{formatModelQpf(m.qpf24hIn)}</div>
                    <Show when={hasSnow() && (m.snow24hIn ?? 0) > 0}>
                      <div class="text-[11px] text-teal-bright">
                        {m.snow24hIn!.toFixed(1)}&quot; snow
                      </div>
                    </Show>
                  </div>
                </div>
              )}
            </For>
          </div>

          {/* Tablet & Desktop comparison matrix */}
          <div class="hidden overflow-x-auto sm:block">
            <table class="num w-full text-left text-xs">
              <thead>
                <tr class="border-b border-border/60 text-xs text-muted">
                  <th class="pb-2 pr-3 font-medium">Model</th>
                  <th class="px-2 pb-2 text-right font-medium">24h Precip</th>
                  <th class="px-2 pb-2 text-right font-medium">48h Precip</th>
                  <Show when={hasSnow()}>
                    <th class="px-2 pb-2 text-right font-medium">24h Snow</th>
                    <th class="px-2 pb-2 text-right font-medium">48h Snow</th>
                  </Show>
                  <th class="px-2 pb-2 text-right font-medium">Low / High</th>
                  <th class="px-2 pb-2 text-right font-medium">Max Gust</th>
                  <Show when={hasCape()}>
                    <th class="pb-2 pl-2 text-right font-medium">CAPE (J/kg)</th>
                  </Show>
                </tr>
              </thead>
              <tbody class="divide-y divide-border/50">
                <For each={props.modelsData?.models ?? []}>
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
                      <Show when={hasSnow()}>
                        <td class="px-2 py-2.5 text-right text-teal-bright">
                          {m.snow24hIn !== null ? `${m.snow24hIn.toFixed(1)}"` : "—"}
                        </td>
                        <td class="px-2 py-2.5 text-right text-teal">
                          {m.snow48hIn !== null ? `${m.snow48hIn.toFixed(1)}"` : "—"}
                        </td>
                      </Show>
                      <td class="px-2 py-2.5 text-right text-text-secondary">
                        {m.minTemp24hF !== null && m.maxTemp24hF !== null
                          ? `${Math.round(m.minTemp24hF)}° / ${Math.round(m.maxTemp24hF)}°`
                          : "—"}
                      </td>
                      <td class="px-2 py-2.5 text-right text-amber-bright">
                        {m.maxGust24hMph !== null ? `${Math.round(m.maxGust24hMph)} mph` : "—"}
                      </td>
                      <Show when={hasCape()}>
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

          <Show when={labels().length > 0 && series().length > 0}>
            <div>
              <WeatherSvgChart
                ariaLabel="Model comparison chart"
                labels={labels()}
                series={series()}
                yUnit={chartVar() === "temp" ? "°" : '"'}
                yMin={chartVar() === "precip" ? 0 : undefined}
                height={220}
              />
            </div>
          </Show>
        </Show>
      </section>
    </Show>
  );
}
