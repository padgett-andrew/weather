import { createMemo, createSignal, For, Show } from "solid-js";
import { WeatherSvgChart } from "@/components/charts/SvgCharts";
import { Layers } from "@/components/ui/Icons";
import { InfoHint, SegmentedControl, Skeleton, useChartTheme } from "@/components/ui/Primitives";
import type { EnsembleApiResponse } from "@/lib/types/dashboard";
import type { PercentileBand, SnowExceedanceOdds } from "@/lib/types/weather";
import { formatHourTick } from "@/services/domain/forecast-utils";

type MetricMode = "snow" | "qpf";

interface EnsembleExplainContext {
  readonly mode: MetricMode;
  readonly hours: number;
  readonly band: PercentileBand | null;
}

interface EnsembleChartProps {
  readonly ensemble: EnsembleApiResponse | null;
  readonly loading: boolean;
  readonly onExplain?: (context: EnsembleExplainContext) => void;
}

function formatBandIn(v: number | null): string {
  return v === null ? "—" : `${v}"`;
}

function buildSnowExceedanceEntries(
  ex: SnowExceedanceOdds | null | undefined
): readonly { readonly label: string; readonly pct: number }[] {
  if (!ex || ex.ge1Pct < 15) return [];
  const candidates: { readonly label: string; readonly pct: number }[] = [
    { label: '1"+', pct: ex.ge1Pct },
  ];
  if (ex.ge4Pct < 15) {
    candidates.push({ label: '2"+', pct: ex.ge2Pct });
  }
  candidates.push({ label: '4"+', pct: ex.ge4Pct });
  if (ex.ge8Pct < 10 && ex.ge4Pct >= 15) {
    candidates.push({ label: '6"+', pct: ex.ge6Pct });
  }
  candidates.push({ label: '8"+', pct: ex.ge8Pct }, { label: '12"+', pct: ex.ge12Pct });
  return candidates.filter((item) => item.pct > 0);
}

export function EnsembleChart(props: EnsembleChartProps) {
  const [userMode, setUserMode] = createSignal<MetricMode | null>(null);
  const getChartTheme = useChartTheme();

  const primaryWindow = createMemo(() => {
    const w = props.ensemble?.windows;
    if (!w) return null;
    if (w.h96 && w.h96.validMembers > 0) return w.h96;
    return w.h72;
  });

  const horizonHours = () => primaryWindow()?.hours ?? 72;

  const hasSnowSignal = createMemo(() => (primaryWindow()?.snowIn.p90 ?? 0) > 0);

  const activeMode = (): MetricMode => (hasSnowSignal() ? (userMode() ?? "snow") : "qpf");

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

  const activeBand = () => {
    const w = primaryWindow();
    return activeMode() === "snow" ? w?.snowIn : w?.qpfIn;
  };

  const validBand = () => {
    const b = activeBand();
    return b && b.validMembers > 0 ? b : null;
  };

  const isDryWindow = createMemo(() => {
    const b = validBand();
    if (!b || b.p90 === null) return false;
    return b.p90 === 0 && (b.p50 === null || b.p50 === 0);
  });

  const exceedanceItems = createMemo(() =>
    activeMode() === "snow" && !isDryWindow()
      ? buildSnowExceedanceEntries(primaryWindow()?.snowExceedance)
      : []
  );

  const headingTitle = () =>
    activeMode() === "snow"
      ? `${horizonHours()}h Snowfall Spread`
      : `${horizonHours()}h Precipitation Spread`;

  return (
    <Show
      when={!(props.loading && !props.ensemble)}
      fallback={
        <section role="status" aria-label="Loading ensemble spread" class="space-y-4">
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
              {headingTitle()}
            </h2>
            <Show when={props.onExplain}>
              <InfoHint
                label={
                  activeMode() === "snow"
                    ? "How to read snowfall spread"
                    : "How to read precipitation spread"
                }
                onClick={() =>
                  props.onExplain!({
                    mode: activeMode(),
                    hours: horizonHours(),
                    band: validBand(),
                  })
                }
              />
            </Show>
          </div>

          <Show when={hasSnowSignal()}>
            <SegmentedControl
              value={activeMode()}
              onChange={setUserMode}
              ariaLabel="Ensemble variable"
              options={[
                { value: "snow", label: "Snow" },
                { value: "qpf", label: "Liquid" },
              ]}
            />
          </Show>
        </div>

        <Show when={!isDryWindow() ? validBand() : null}>
          {(b) => (
            <div class="space-y-1">
              <div class="num flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                <span>
                  Low <strong class="font-semibold text-text">{formatBandIn(b().p10)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Median{" "}
                  <strong class="font-semibold text-teal-bright">{formatBandIn(b().p50)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  High{" "}
                  <strong class="font-semibold text-amber-bright">{formatBandIn(b().p90)}</strong>
                </span>
              </div>

              <Show when={exceedanceItems().length > 0}>
                <div class="num flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  <span>Chance of totals:</span>
                  <For each={exceedanceItems()}>
                    {(item, idx) => (
                      <>
                        <Show when={idx() > 0}>
                          <span aria-hidden="true">·</span>
                        </Show>
                        <span>
                          {item.label} <strong class="font-semibold text-text">{item.pct}%</strong>
                        </span>
                      </>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          )}
        </Show>

        <Show
          when={!isDryWindow()}
          fallback={
            <p class="text-sm text-muted">
              {horizonHours() > 72
                ? `Dry across models over the next ${horizonHours()} hours.`
                : "Dry across models over the next 72 hours."}
            </p>
          }
        >
          <div>
            <Show
              when={sampled().length > 0 && validBand() !== null}
              fallback={
                <div class="flex h-56 items-center justify-center text-xs text-muted">
                  Ensemble chart unavailable.
                </div>
              }
            >
              <WeatherSvgChart
                ariaLabel={`${horizonHours()}-hour ${activeMode() === "snow" ? "snowfall" : "precipitation"} spread chart`}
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
