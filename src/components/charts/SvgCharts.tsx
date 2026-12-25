import { computeChartLeftPad, formatChartTick } from "@apadgett/design/charts";
import {
  ChartCrosshair,
  ChartFrame,
  ChartGrid,
  ChartPlot,
  ChartBand as DesignChartBand,
  ChartSeries as DesignChartSeries,
} from "@apadgett/design/solid/charts";
import { createMemo, For, Show } from "solid-js";
import { type AxisBounds, computeAxisBounds, tickValueAtSlot, Y_TICK_SLOTS } from "./chart-bounds";
import type {
  ChartBand,
  ChartSeries,
  ReferenceLineSpec,
  WeatherSvgChartProps,
} from "./chart-types";
import {
  formatChartLiveAnnouncement,
  WeatherChartReadout,
  WeatherChartSvgExtras,
} from "./WeatherChartReadout";

export type { ChartSeries };

function pushFiniteNumbers(target: number[], values: readonly (number | null)[]): void {
  for (const v of values) {
    if (typeof v === "number" && Number.isFinite(v)) target.push(v);
  }
}

function collectAxisValues(
  series: readonly ChartSeries[],
  axis: "left" | "right",
  band?: ChartBand,
  referenceLines?: readonly ReferenceLineSpec[]
): number[] {
  const nums: number[] = [];
  for (const s of series) {
    if ((axis === "right") !== (s.yAxis === "right")) continue;
    pushFiniteNumbers(nums, s.values);
  }
  if (axis === "left" && band) {
    pushFiniteNumbers(nums, band.lower);
    pushFiniteNumbers(nums, band.upper);
  }
  if (axis === "left" && referenceLines) {
    for (const r of referenceLines) {
      if (r.includeInBounds !== false) nums.push(r.value);
    }
  }
  return nums;
}

function computeRightPad(axisBounds: AxisBounds, unit: string | undefined): number {
  const labels = Y_TICK_SLOTS.map((slot) =>
    formatChartTick(tickValueAtSlot(axisBounds, slot), axisBounds.min, axisBounds.max, unit)
  );
  return Math.min(64, computeChartLeftPad(labels, 40));
}

/**
 * Composable meteorology chart built on `@apadgett/design/solid/charts`
 * (`ChartFrame`, `ChartPlot`, `ChartGrid`, `ChartBand`, `ChartSeries`, `ChartCrosshair`)
 * with Fritsch-Carlson monotone splines, vertical gradient area fades, dual-axis
 * precipitation bars, reference thresholds, and keyboard/SR scrubbing.
 */
export function WeatherSvgChart(props: WeatherSvgChartProps) {
  const hasRightAxis = createMemo(() => props.series.some((s) => s.yAxis === "right"));
  const bounds = createMemo(() =>
    computeAxisBounds(
      collectAxisValues(props.series, "left", props.band, props.referenceLines),
      props.yMin,
      props.yMax
    )
  );
  const rightBounds = createMemo(() =>
    computeAxisBounds(collectAxisValues(props.series, "right"), props.yRightMin, props.yRightMax)
  );
  const yTicks = createMemo(() => Y_TICK_SLOTS.map((slot) => tickValueAtSlot(bounds(), slot)));
  const rightPad = createMemo(() =>
    hasRightAxis() ? computeRightPad(rightBounds(), props.yRightUnit) : 12
  );
  const minXSpacingPx = createMemo(() => {
    const maxChars = props.labels.reduce((m, s) => Math.max(m, s.length), 3);
    return Math.max(76, Math.round(maxChars * 7.8 + 18));
  });

  const barSeries = createMemo(() => props.series.filter((s) => s.kind === "bar"));
  const lineSeries = createMemo(() => props.series.filter((s) => s.kind !== "bar"));
  const leftCrosshairMarkers = createMemo(() =>
    lineSeries()
      .filter((s) => s.yAxis !== "right")
      .map((s) => ({ values: s.values, color: s.color }))
  );

  return (
    <ChartFrame
      surface="plain"
      labels={props.labels}
      yMin={bounds().min}
      yMax={bounds().max}
      yTicks={yTicks()}
      yUnit={props.yUnit}
      height={props.height ?? 230}
      defaultWidth={350}
      topPad={14}
      bottomPad={28}
      rightPad={rightPad()}
      minLeftPad={38}
      class="gap-2"
      announcePoint={(idx) =>
        formatChartLiveAnnouncement({
          labels: props.labels,
          series: props.series,
          readoutNotes: props.readoutNotes,
          yUnit: props.yUnit,
          yRightUnit: props.yRightUnit,
          activeIndex: idx,
          isCompact: false,
        })
      }
    >
      <WeatherChartReadout
        series={props.series}
        band={props.band}
        readoutNotes={props.readoutNotes}
        yUnit={props.yUnit}
        yRightUnit={props.yRightUnit}
      />

      <ChartPlot
        ariaLabel={props.ariaLabel ?? "Weather chart"}
        class="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        <ChartGrid minXSpacingPx={minXSpacingPx()} />

        <WeatherChartSvgExtras
          rightBounds={rightBounds()}
          hasRightAxis={hasRightAxis()}
          yRightUnit={props.yRightUnit}
          barSeries={barSeries()}
          referenceLines={props.referenceLines}
          verticalMarkers={props.verticalMarkers}
        />

        <Show when={props.band}>
          {(b) => (
            <DesignChartBand
              lower={b().lower}
              upper={b().upper}
              color={b().color}
              opacity={b().opacity ?? 0.16}
              curve="monotone"
            />
          )}
        </Show>

        <For each={lineSeries()}>
          {(series) => (
            <DesignChartSeries
              values={series.values}
              color={series.color}
              strokeWidth={series.strokeWidth ?? 2.2}
              dashed={series.dashed}
              area={series.kind === "area"}
              areaTopOpacity={series.fillOpacity ?? 0.24}
              curve="monotone"
              showActiveDot={false}
            />
          )}
        </For>

        <ChartCrosshair markers={leftCrosshairMarkers()} />
      </ChartPlot>
    </ChartFrame>
  );
}
