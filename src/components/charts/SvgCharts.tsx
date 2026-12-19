import { createMemo, Show } from "solid-js";
import { type AxisBounds, computeAxisBounds, tickValueAtSlot, Y_TICK_SLOTS } from "./chart-bounds";
import type {
  ChartBand,
  ChartSeries,
  ReferenceLineSpec,
  WeatherSvgChartProps,
} from "./chart-types";
import {
  buildChartBandPath,
  computeChartLeftPad,
  computeXTickIndices,
  createChartTouchScrub,
  createChartWidth,
  formatChartTick,
} from "./chart-utils";
import { SvgAxesLayer } from "./SvgAxesLayer";
import {
  ChartCrosshairOverlay,
  ChartLegendReadout,
  ChartSeriesLayer,
  ChartXAxisLabels,
} from "./SvgChartLayers";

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

function computeAxisLabelWidth(
  axisBounds: AxisBounds,
  unit: string | undefined,
  minPx: number
): number {
  const labels = Y_TICK_SLOTS.map((slot) =>
    formatChartTick(tickValueAtSlot(axisBounds, slot), axisBounds.min, axisBounds.max, unit)
  );
  return Math.min(64, computeChartLeftPad(labels, minPx));
}

function resolveScrubIndex(
  clientX: number,
  rect: DOMRect,
  chartWidth: number,
  leftPad: number,
  plotW: number,
  labelCount: number
): number | null {
  if (labelCount === 0 || rect.width <= 0) return null;
  const relX = ((clientX - rect.left) / rect.width) * chartWidth;
  const clamped = Math.max(leftPad, Math.min(leftPad + plotW, relX));
  const idx = labelCount === 1 ? 0 : Math.round(((clamped - leftPad) / plotW) * (labelCount - 1));
  return Math.max(0, Math.min(labelCount - 1, idx));
}

function computeChartXTickIndices(
  labels: readonly string[],
  plotW: number,
  isCompact: boolean
): number[] {
  const maxChars = labels.reduce((m, s) => Math.max(m, s.length), 3);
  const spacing = Math.max(isCompact ? 78 : 88, Math.round(maxChars * 7.8 + 18));
  return computeXTickIndices(labels.length, plotW, spacing);
}

export function WeatherSvgChart(props: WeatherSvgChartProps) {
  const chartBox = createChartWidth(350);
  const width = () => chartBox.width();
  const height = () => {
    const requested = props.height ?? 230;
    return chartBox.isCompact() ? Math.max(210, Math.min(requested, 235)) : requested;
  };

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
  const pad = createMemo(() => ({
    top: 14,
    right: hasRightAxis() ? computeAxisLabelWidth(rightBounds(), props.yRightUnit, 40) : 10,
    bottom: 26,
    left: computeAxisLabelWidth(bounds(), props.yUnit, 38),
  }));

  const plotW = () => Math.max(120, width() - pad().left - pad().right);
  const plotH = () => Math.max(100, height() - pad().top - pad().bottom);

  const xAt = (i: number) =>
    props.labels.length <= 1
      ? pad().left + plotW() / 2
      : pad().left + (i / (props.labels.length - 1)) * plotW();
  const mapToPlotY = (v: number, b: AxisBounds) =>
    pad().top + plotH() * (1 - (v - b.min) / (b.max - b.min || 1));
  const yAt = (v: number) => mapToPlotY(v, bounds());
  const yAtRight = (v: number) => mapToPlotY(v, rightBounds());
  const yMapper = (series: ChartSeries) => (series.yAxis === "right" ? yAtRight : yAt);

  const xTickIndices = createMemo(() =>
    computeChartXTickIndices(props.labels, plotW(), chartBox.isCompact())
  );

  const scrub = createChartTouchScrub({
    container: chartBox.element,
    width,
    count: () => props.labels.length,
    resolveIndex: (clientX, rect) =>
      resolveScrubIndex(clientX, rect, width(), pad().left, plotW(), props.labels.length),
  });

  return (
    <div ref={chartBox.ref} class="relative w-full select-none">
      <ChartLegendReadout
        labels={props.labels}
        series={props.series}
        band={props.band}
        readoutNotes={props.readoutNotes}
        yUnit={props.yUnit}
        yRightUnit={props.yRightUnit}
        activeIndex={scrub.hoverIdx()}
        isCompact={chartBox.isCompact()}
        pinned={scrub.pinned()}
        onClearPin={() => scrub.clear()}
      />

      <svg
        viewBox={`0 0 ${width()} ${height()}`}
        tabindex={0}
        class="block h-auto w-full touch-pan-y overflow-visible rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        role="img"
        aria-roledescription="interactive chart"
        aria-label={props.ariaLabel ?? "Weather chart"}
        {...scrub.handlers}
      >
        <SvgAxesLayer
          width={width()}
          pad={pad()}
          bounds={bounds()}
          rightBounds={rightBounds()}
          hasRightAxis={hasRightAxis()}
          yUnit={props.yUnit}
          yRightUnit={props.yRightUnit}
          yAt={yAt}
          bottomY={pad().top + plotH()}
          labelsCount={props.labels.length}
          xAt={xAt}
          referenceLines={props.referenceLines}
          verticalMarkers={props.verticalMarkers}
        />

        <Show when={props.band}>
          {(b) => (
            <path
              d={buildChartBandPath(props.labels.length, b().lower, b().upper, xAt, yAt)}
              fill={b().color}
              opacity={b().opacity ?? 0.22}
            />
          )}
        </Show>

        <ChartSeriesLayer
          labelsCount={props.labels.length}
          series={props.series}
          plotW={plotW()}
          baseY={pad().top + plotH()}
          xAt={xAt}
          yMapper={yMapper}
        />

        <ChartXAxisLabels
          labels={props.labels}
          tickIndices={xTickIndices()}
          height={height()}
          xAt={xAt}
        />

        <ChartCrosshairOverlay
          activeIndex={scrub.hoverIdx()}
          series={props.series}
          topY={pad().top}
          bottomY={pad().top + plotH()}
          xAt={xAt}
          yMapper={yMapper}
        />
      </svg>
    </div>
  );
}
