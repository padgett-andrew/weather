import { createMemo, createSignal, For, Show } from "solid-js";
import { WeatherSvgChart } from "@/components/charts/SvgCharts";
import { Layers } from "@/components/ui/Icons";
import { InfoHint, SegmentedControl, Skeleton, useChartTheme } from "@/components/ui/Primitives";
import { formatShortHour, type EnsembleApiResponse } from "@/lib/types/dashboard";

interface EnsembleChartProps {
  readonly ensemble: EnsembleApiResponse | null;
  readonly loading: boolean;
  readonly onExplain?: () => void;
}

type MetricMode = "snow" | "qpf";

export function EnsembleChart(props: EnsembleChartProps) {
  const [mode, setMode] = createSignal<MetricMode>("qpf");
  const getChartTheme = useChartTheme();

  const sampled = createMemo(() => {
    if (!props.ensemble) return [];
    return props.ensemble.hourly
      .filter((_, idx) => idx % 2 === 0)
      .map((pt) => {
        const band = mode() === "snow" ? pt.cumulativeSnowIn : pt.cumulativePrecipIn;
        return {
          label: formatShortHour(pt.validTime),
          p10: band.p10,
          p50: band.p50,
          p90: band.p90,
          agreementPct: pt.agreementPct,
        };
      });
  });

  const band72 = () => {
    const h72 = props.ensemble?.windows.h72;
    return mode() === "snow" ? h72?.snowIn : h72?.qpfIn;
  };

  return (
    <Show
      when={!(props.loading && !props.ensemble)}
      fallback={
        <section role="status" aria-label="Loading 72-hour ensemble spread" class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="space-y-1.5">
              <Skeleton class="h-6 w-56 max-w-full rounded-lg" />
              <Skeleton variant="text" class="w-64 max-w-full" />
            </div>
            <Skeleton class="h-9 w-40 rounded-full" />
          </div>
          <div class="grid grid-cols-3 gap-2.5 sm:max-w-md">
            <For each={[0, 1, 2]}>
              {() => <Skeleton class="h-14 w-full rounded-[14px]" />}
            </For>
          </div>
          <Skeleton class="h-56 w-full rounded-2xl" />
        </section>
      }
    >
      <section class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-start gap-2">
            <Layers class="mt-1 h-4 w-4 shrink-0 text-teal-bright" />
            <div>
              <div class="flex items-center gap-1.5">
                <h2 class="font-display text-lg font-semibold tracking-tight text-text">
                  72h Ensemble Spread (P10 / P50 / P90)
                </h2>
                <Show when={props.onExplain}>
                  <InfoHint
                    label="How to read P10, P50, and P90 ensemble fan charts"
                    onClick={() => props.onExplain!()}
                  />
                </Show>
              </div>
              <p class="text-xs text-muted">
                {props.ensemble?.totalMembers ?? 0} members across GEFS, ECMWF &amp; ICON — boom vs.
                bust range
              </p>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <Show when={band72()}>
              {(b) => (
                <div class="num hidden items-center gap-1.5 lg:flex">
                  <span class="inline-flex items-center gap-1.5 rounded-full bg-surface-calm px-3 py-1.5 text-xs">
                    <span class="text-muted">P10</span>
                    <strong class="font-semibold text-text">{b().p10 ?? "—"}&quot;</strong>
                  </span>
                  <span class="inline-flex items-center gap-1.5 rounded-full bg-surface-calm px-3 py-1.5 text-xs">
                    <span class="text-muted">P50</span>
                    <strong class="font-semibold text-accent-bright">{b().p50 ?? "—"}&quot;</strong>
                  </span>
                  <span class="inline-flex items-center gap-1.5 rounded-full bg-surface-calm px-3 py-1.5 text-xs">
                    <span class="text-muted">P90</span>
                    <strong class="font-semibold text-amber-bright">{b().p90 ?? "—"}&quot;</strong>
                  </span>
                </div>
              )}
            </Show>

            <SegmentedControl
              value={mode()}
              onChange={setMode}
              ariaLabel="Ensemble variable"
              options={[
                { value: "qpf", label: "QPF (in)" },
                { value: "snow", label: "Snow (in)" },
              ]}
            />
          </div>
        </div>

        <Show when={band72()}>
          {(b) => (
            <div class="num grid grid-cols-3 gap-2.5 sm:max-w-md lg:hidden">
              <div class="tonal-tile px-3 py-2">
                <div class="text-[11px] text-muted">P10 (Bust)</div>
                <div class="mt-0.5 text-sm font-semibold text-text">{b().p10 ?? "—"}&quot;</div>
              </div>
              <div class="tonal-tile px-3 py-2">
                <div class="text-[11px] text-muted">P50 (Median)</div>
                <div class="mt-0.5 text-sm font-semibold text-accent-bright">
                  {b().p50 ?? "—"}&quot;
                </div>
              </div>
              <div class="tonal-tile px-3 py-2">
                <div class="text-[11px] text-muted">P90 (Boom)</div>
                <div class="mt-0.5 text-sm font-semibold text-amber-bright">
                  {b().p90 ?? "—"}&quot;
                </div>
              </div>
            </div>
          )}
        </Show>

        <div>
          <Show
            when={sampled().length > 0}
            fallback={
              <div class="flex h-56 items-center justify-center text-xs text-muted">
                No ensemble time series available.
              </div>
            }
          >
            <WeatherSvgChart
              ariaLabel="72-hour ensemble spread chart"
              labels={sampled().map((d) => d.label)}
              yUnit='"'
              yMin={0}
              height={215}
              band={{
                label: "P10–P90 spread",
                color: getChartTheme().amber,
                lower: sampled().map((d) => d.p10),
                upper: sampled().map((d) => d.p90),
                opacity: 0.16,
              }}
              series={[
                {
                  id: "p90",
                  label: "P90 (Boom)",
                  color: getChartTheme().amber,
                  values: sampled().map((d) => d.p90),
                  dashed: true,
                  strokeWidth: 1.6,
                },
                {
                  id: "p50",
                  label: "P50 (Median)",
                  color: getChartTheme().teal,
                  values: sampled().map((d) => d.p50),
                  strokeWidth: 2.5,
                },
                {
                  id: "p10",
                  label: "P10 (Bust)",
                  color: getChartTheme().muted,
                  values: sampled().map((d) => d.p10),
                  dashed: true,
                  strokeWidth: 1.4,
                },
              ]}
            />
          </Show>
        </div>
      </section>
    </Show>
  );
}
