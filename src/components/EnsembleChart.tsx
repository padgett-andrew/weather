import { createMemo, createSignal, Show } from "solid-js";
import { WeatherSvgChart } from "@/components/charts/SvgCharts";
import { Layers } from "@/components/ui/Icons";
import { InfoHint, SegmentedControl, Skeleton, useChartTheme } from "@/components/ui/Primitives";
import type { EnsembleApiResponse } from "@/lib/types/dashboard";
import { formatHourTick } from "@/services/domain/forecast-utils";

interface EnsembleChartProps {
  readonly ensemble: EnsembleApiResponse | null;
  readonly loading: boolean;
  readonly onExplain?: () => void;
}

type MetricMode = "snow" | "qpf";

function formatBandIn(v: number | null): string {
  return v === null ? "—" : `${v}"`;
}

export function EnsembleChart(props: EnsembleChartProps) {
  const [mode, setMode] = createSignal<MetricMode>("qpf");
  const getChartTheme = useChartTheme();

  const hasSnowSignal = createMemo(() => {
    const snow72 = props.ensemble?.windows.h72.snowIn;
    return (snow72?.p90 ?? 0) > 0;
  });

  const activeMode = (): MetricMode => (hasSnowSignal() ? mode() : "qpf");

  const sampled = createMemo(() => {
    if (!props.ensemble) return [];
    const hourly = props.ensemble.hourly;
    return hourly
      .filter((_, idx) => idx % 2 === 0 || idx === hourly.length - 1)
      .map((pt) => {
        const band = activeMode() === "snow" ? pt.cumulativeSnowIn : pt.cumulativePrecipIn;
        return {
          label: formatHourTick(pt.validTime, true),
          p10: band.p10,
          p50: band.p50,
          p90: band.p90,
          agreementPct: pt.agreementPct,
        };
      });
  });

  const band72 = () => {
    const h72 = props.ensemble?.windows.h72;
    return activeMode() === "snow" ? h72?.snowIn : h72?.qpfIn;
  };

  const validBand72 = () => {
    const b = band72();
    return b && b.validMembers > 0 ? b : null;
  };

  const isDry72h = createMemo(() => {
    const b = validBand72();
    if (!b || b.p90 === null) return false;
    return b.p90 === 0 && (b.p50 === null || b.p50 === 0);
  });

  return (
    <Show
      when={!(props.loading && !props.ensemble)}
      fallback={
        <section role="status" aria-label="Loading 72-hour ensemble spread" class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <Skeleton class="h-6 w-52 max-w-full rounded-lg" />
            <Skeleton class="h-9 w-36 rounded-full" />
          </div>
          <Skeleton class="h-4 w-56 rounded-md" />
          <Skeleton class="h-56 w-full rounded-2xl" />
        </section>
      }
    >
      <section class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <Layers class="h-4 w-4 shrink-0 text-teal-bright" />
            <h2 class="font-display text-lg font-semibold tracking-tight text-text">
              72h Precipitation Spread
            </h2>
            <Show when={props.onExplain}>
              <InfoHint
                label="How to read precipitation spread"
                onClick={() => props.onExplain!()}
              />
            </Show>
          </div>

          <Show when={hasSnowSignal()}>
            <SegmentedControl
              value={activeMode()}
              onChange={setMode}
              ariaLabel="Ensemble variable"
              options={[
                { value: "qpf", label: "Liquid" },
                { value: "snow", label: "Snow" },
              ]}
            />
          </Show>
        </div>

        <Show when={!isDry72h() ? validBand72() : null}>
          {(b) => (
            <div class="num flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
              <span>
                Low <strong class="font-semibold text-text">{formatBandIn(b().p10)}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Median{" "}
                <strong class="font-semibold text-accent-bright">{formatBandIn(b().p50)}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                High{" "}
                <strong class="font-semibold text-amber-bright">{formatBandIn(b().p90)}</strong>
              </span>
            </div>
          )}
        </Show>

        <Show
          when={!isDry72h()}
          fallback={<p class="text-sm text-muted">Dry across models over the next 72 hours.</p>}
        >
          <div>
            <Show
              when={sampled().length > 0 && validBand72() !== null}
              fallback={
                <div class="flex h-56 items-center justify-center text-xs text-muted">
                  Ensemble chart unavailable.
                </div>
              }
            >
              <WeatherSvgChart
                ariaLabel="72-hour precipitation spread chart"
                labels={sampled().map((d) => d.label)}
                yUnit='"'
                yMin={0}
                height={215}
                band={{
                  label: "Low–High spread",
                  color: getChartTheme().amber,
                  lower: sampled().map((d) => d.p10),
                  upper: sampled().map((d) => d.p90),
                  opacity: 0.16,
                  showInLegend: false,
                }}
                series={[
                  {
                    id: "p90",
                    label: "High",
                    color: getChartTheme().amber,
                    values: sampled().map((d) => d.p90),
                    dashed: true,
                    strokeWidth: 1.6,
                  },
                  {
                    id: "p50",
                    label: "Median",
                    color: getChartTheme().teal,
                    values: sampled().map((d) => d.p50),
                    strokeWidth: 2.5,
                  },
                  {
                    id: "p10",
                    label: "Low",
                    color: getChartTheme().muted,
                    values: sampled().map((d) => d.p10),
                    dashed: true,
                    strokeWidth: 1.4,
                  },
                ]}
              />
            </Show>
          </div>
        </Show>
      </section>
    </Show>
  );
}
