import { createMemo, For, Show } from "solid-js";
import { X } from "@/components/ui/Icons";
import {
  computeAxisBounds,
  formatReadoutValue,
  tickValueAtSlot,
  Y_TICK_SLOTS,
} from "./chart-bounds";
import {
  buildChartAreaPath,
  buildChartBandPath,
  buildChartLinePath,
  computeXTickIndices,
  createChartTouchScrub,
  createChartWidth,
  formatChartTick,
} from "./chart-utils";
import { SvgAxesLayer } from "./SvgAxesLayer";

export interface ChartSeries {
  readonly id: string;
  readonly label: string;
  readonly color: string;
  readonly values: readonly (number | null)[];
  readonly kind?: "line" | "area" | "bar";
  readonly yAxis?: "left" | "right";
  readonly dashed?: boolean;
  readonly strokeWidth?: number;
  readonly fillOpacity?: number;
  readonly unit?: string;
  readonly formatValue?: (value: number, index: number) => string;
}

export interface ChartBand {
  readonly label: string;
  readonly color: string;
  readonly lower: readonly (number | null)[];
  readonly upper: readonly (number | null)[];
  readonly opacity?: number;
  readonly showInLegend?: boolean;
}

export interface ReferenceLineSpec {
  readonly value: number;
  readonly color: string;
  readonly label?: string;
  readonly includeInBounds?: boolean;
}

export interface WeatherSvgChartProps {
  readonly labels: readonly string[];
  readonly series: readonly ChartSeries[];
  readonly band?: ChartBand;
  readonly referenceLines?: readonly ReferenceLineSpec[];
  readonly height?: number;
  readonly yUnit?: string;
  readonly yMin?: number;
  readonly yMax?: number;
  readonly yRightUnit?: string;
  readonly yRightMin?: number;
  readonly yRightMax?: number;
  readonly ariaLabel?: string;
}

export function WeatherSvgChart(props: WeatherSvgChartProps) {
  const chartBox = createChartWidth(350);
  const width = () => chartBox.width();
  const height = () => {
    const requested = props.height ?? 230;
    return chartBox.isCompact() ? Math.max(210, Math.min(requested, 235)) : requested;
  };

  const hasRightAxis = createMemo(() =>
    props.series.some((s) => s.yAxis === "right")
  );

  const bounds = createMemo(() => {
    const nums: number[] = [];
    for (const s of props.series) {
      if (s.yAxis === "right") continue;
      for (const v of s.values) {
        if (typeof v === "number" && Number.isFinite(v)) nums.push(v);
      }
    }
    if (props.band) {
      for (const v of props.band.lower) if (typeof v === "number" && Number.isFinite(v)) nums.push(v);
      for (const v of props.band.upper) if (typeof v === "number" && Number.isFinite(v)) nums.push(v);
    }
    if (props.referenceLines) {
      for (const r of props.referenceLines) {
        if (r.includeInBounds !== false) nums.push(r.value);
      }
    }
    return computeAxisBounds(nums, props.yMin, props.yMax);
  });

  const rightBounds = createMemo(() => {
    const nums: number[] = [];
    for (const s of props.series) {
      if (s.yAxis !== "right") continue;
      for (const v of s.values) {
        if (typeof v === "number" && Number.isFinite(v)) nums.push(v);
      }
    }
    return computeAxisBounds(nums, props.yRightMin, props.yRightMax);
  });

  const pad = createMemo(() => {
    const lb = bounds();
    const leftChars = Math.max(
      3,
      ...Y_TICK_SLOTS.map(
        (slot) => formatChartTick(tickValueAtSlot(lb, slot), lb.min, lb.max, props.yUnit).length
      )
    );
    const left = Math.max(38, Math.min(58, Math.round(leftChars * 7.2 + 12)));

    let right = 10;
    if (hasRightAxis()) {
      const rb = rightBounds();
      const rightChars = Math.max(
        3,
        ...Y_TICK_SLOTS.map(
          (slot) =>
            formatChartTick(tickValueAtSlot(rb, slot), rb.min, rb.max, props.yRightUnit).length
        )
      );
      right = Math.max(40, Math.min(58, Math.round(rightChars * 7.2 + 12)));
    }
    return { top: 14, right, bottom: 26, left };
  });

  const plotW = () => Math.max(120, width() - pad().left - pad().right);
  const plotH = () => Math.max(100, height() - pad().top - pad().bottom);

  const xAt = (i: number) => {
    const n = props.labels.length;
    if (n <= 1) return pad().left + plotW() / 2;
    return pad().left + (i / (n - 1)) * plotW();
  };

  const yAt = (v: number) => {
    const { min, max } = bounds();
    const t = (v - min) / (max - min || 1);
    return pad().top + plotH() * (1 - t);
  };

  const yAtRight = (v: number) => {
    const { min, max } = rightBounds();
    const t = (v - min) / (max - min || 1);
    return pad().top + plotH() * (1 - t);
  };

  const yMapper = (series: ChartSeries) =>
    series.yAxis === "right" ? yAtRight : yAt;

  const xTickIndices = createMemo(() => {
    const maxLabelChars = props.labels.reduce((m, s) => Math.max(m, s.length), 3);
    const dynamicSpacing = Math.max(
      chartBox.isCompact() ? 78 : 88,
      Math.round(maxLabelChars * 7.8 + 18)
    );
    return computeXTickIndices(props.labels.length, plotW(), dynamicSpacing);
  });

  const scrub = createChartTouchScrub({
    container: chartBox.element,
    width,
    resolveIndex: (clientX, rect) => {
      const n = props.labels.length;
      if (n === 0 || rect.width <= 0) return null;
      const relX = ((clientX - rect.left) / rect.width) * width();
      const left = pad().left;
      const clamped = Math.max(left, Math.min(left + plotW(), relX));
      const idx = n === 1 ? 0 : Math.round(((clamped - left) / plotW()) * (n - 1));
      return Math.max(0, Math.min(n - 1, idx));
    },
  });

  const activePoint = createMemo(() => {
    const idx = scrub.hoverIdx();
    return idx === null ? null : { idx };
  });

  return (
    <div ref={chartBox.ref} class="relative w-full select-none">
      {/* Compact borderless legend / live scrub readout */}
      <div class="mb-2 flex min-h-[44px] items-center justify-between gap-2 text-xs sm:min-h-[28px]">
        <Show
          when={activePoint()}
          fallback={
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
              <For each={props.series}>
                {(s) => (
                  <span class="inline-flex items-center gap-1.5">
                    <span
                      class="inline-block h-2 w-2 rounded-full"
                      style={{ background: s.color }}
                      aria-hidden="true"
                    />
                    <span>{s.label}</span>
                  </span>
                )}
              </For>
              <Show when={props.band && props.band.showInLegend !== false ? props.band : null}>
                {(b) => (
                  <span class="inline-flex items-center gap-1.5">
                    <span
                      class="inline-block h-2 w-3 rounded-xs opacity-45"
                      style={{ background: b().color }}
                      aria-hidden="true"
                    />
                    <span>{b().label}</span>
                  </span>
                )}
              </Show>
            </div>
          }
        >
          {(pt) => {
            const idx = () => pt().idx;
            return (
              <>
                <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-0.5">
                  <span class="font-semibold text-text">{props.labels[idx()]}</span>
                  <For each={props.series}>
                    {(s) => {
                      const v = () => s.values[idx()];
                      const fallbackUnit =
                        s.yAxis === "right" ? (props.yRightUnit ?? "") : (props.yUnit ?? "");
                      return (
                        <Show when={typeof v() === "number" && Number.isFinite(v())}>
                          <span class="num inline-flex items-center gap-1 text-text-secondary">
                            <span
                              class="inline-block h-2 w-2 shrink-0 rounded-full"
                              style={{ background: s.color }}
                              aria-hidden="true"
                            />
                            <span class="truncate">{s.label}</span>
                            <strong class="font-semibold text-text">
                              {s.formatValue
                                ? s.formatValue(v()!, idx())
                                : formatReadoutValue(v()!, s.unit ?? fallbackUnit, chartBox.isCompact())}
                            </strong>
                          </span>
                        </Show>
                      );
                    }}
                  </For>
                </div>
                <Show when={scrub.pinned()}>
                  <button
                    type="button"
                    onClick={() => scrub.clear()}
                    aria-label="Clear pinned chart readout"
                    class="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:h-7 sm:w-7"
                  >
                    <span class="inline-flex h-7 w-7 items-center justify-center rounded-full bg-surface-elevated transition hover:bg-surface-hover">
                      <X class="h-3.5 w-3.5" />
                    </span>
                  </button>
                </Show>
              </>
            );
          }}
        </Show>
      </div>

      <svg
        viewBox={`0 0 ${width()} ${height()}`}
        class="block h-auto w-full touch-pan-y overflow-visible"
        role="img"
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
          referenceLines={props.referenceLines}
        />

        {/* Optional Ensemble / Spread Band */}
        <Show when={props.band}>
          {(b) => (
            <path
              d={buildChartBandPath(props.labels.length, b().lower, b().upper, xAt, yAt)}
              fill={b().color}
              opacity={b().opacity ?? 0.22}
            />
          )}
        </Show>

        {/* Bar Series */}
        <For each={props.series.filter((s) => s.kind === "bar")}>
          {(series) => {
            const barW = () =>
              Math.max(3, Math.min(18, (plotW() / Math.max(1, props.labels.length)) * 0.55));
            const baseY = () => pad().top + plotH();
            const mapY = (v: number) => yMapper(series)(v);
            return (
              <For each={series.values}>
                {(val, i) => (
                  <Show when={typeof val === "number" && Number.isFinite(val) && val > 0}>
                    <rect
                      x={xAt(i()) - barW() / 2}
                      y={mapY(val!)}
                      width={barW()}
                      height={Math.max(1, baseY() - mapY(val!))}
                      rx="2"
                      fill={series.color}
                      opacity={series.fillOpacity ?? 0.55}
                    />
                  </Show>
                )}
              </For>
            );
          }}
        </For>

        {/* Area & Line Series */}
        <For each={props.series.filter((s) => s.kind !== "bar")}>
          {(series) => {
            const mapY = (v: number) => yMapper(series)(v);
            return (
              <g>
                <Show when={series.kind === "area"}>
                  <path
                    d={buildChartAreaPath(series.values, xAt, mapY, pad().top + plotH())}
                    fill={series.color}
                    opacity={series.fillOpacity ?? 0.16}
                  />
                </Show>
                <path
                  d={buildChartLinePath(series.values, xAt, mapY)}
                  fill="none"
                  stroke={series.color}
                  stroke-width={series.strokeWidth ?? 2}
                  stroke-dasharray={series.dashed ? "5 4" : undefined}
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </g>
            );
          }}
        </For>

        {/* X Axis Labels */}
        <For each={xTickIndices()}>
          {(idx) => (
            <text
              x={xAt(idx)}
              y={height() - 6}
              text-anchor={idx === 0 ? "start" : idx === props.labels.length - 1 ? "end" : "middle"}
              fill="var(--pd-color-chart-axis)"
              font-size="12"
            >
              {props.labels[idx]}
            </text>
          )}
        </For>

        {/* Active Crosshair & Dots */}
        <Show when={activePoint()}>
          {(pt) => {
            const idx = () => pt().idx;
            const x = () => xAt(idx());
            return (
              <g>
                <line
                  x1={x()}
                  x2={x()}
                  y1={pad().top}
                  y2={pad().top + plotH()}
                  stroke="var(--pd-color-chart-crosshair)"
                  stroke-width="1"
                  stroke-dasharray="3 3"
                />
                <For each={props.series}>
                  {(s) => {
                    const v = () => s.values[idx()];
                    return (
                      <Show when={typeof v() === "number" && Number.isFinite(v())}>
                        <circle
                          cx={x()}
                          cy={yMapper(s)(v()!)}
                          r="4"
                          fill={s.color}
                          stroke="var(--pd-color-chart-dot-stroke)"
                          stroke-width="1.5"
                        />
                      </Show>
                    );
                  }}
                </For>
              </g>
            );
          }}
        </Show>
      </svg>
    </div>
  );
}
