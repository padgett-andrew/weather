import { createMemo, For, Show } from "solid-js";
import { X } from "@/components/ui/Icons";
import {
  buildChartAreaPath,
  buildChartBandPath,
  buildChartLinePath,
  computeXTickIndices,
  createChartTouchScrub,
  createChartWidth,
  formatChartTick,
} from "./chart-utils";

export interface ChartSeries {
  readonly id: string;
  readonly label: string;
  readonly color: string;
  readonly values: readonly (number | null)[];
  readonly kind?: "line" | "area" | "bar";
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
  readonly ariaLabel?: string;
}

const Y_TICK_SLOTS = [0, 1, 2, 3, 4] as const;

function formatReadoutValue(v: number, unit: string, compact: boolean): string {
  if (compact && Math.abs(v) >= 10) return `${Math.round(v)}${unit}`;
  if (Math.abs(v) >= 10) return `${Number(v.toFixed(1))}${unit}`;
  return `${Number(v.toFixed(2))}${unit}`;
}

export function WeatherSvgChart(props: WeatherSvgChartProps) {
  const chartBox = createChartWidth(350);
  const width = () => chartBox.width();
  const height = () => {
    const requested = props.height ?? 230;
    return chartBox.isCompact() ? Math.max(210, Math.min(requested, 235)) : requested;
  };

  const bounds = createMemo(() => {
    const nums: number[] = [];
    for (const s of props.series) {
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
    let min = props.yMin ?? (nums.length ? Math.min(...nums) : 0);
    let max = props.yMax ?? (nums.length ? Math.max(...nums) : 10);
    if (min === max) {
      min -= 1;
      max += 1;
    } else if (props.yMin === undefined || props.yMax === undefined) {
      const span = max - min;
      if (props.yMin === undefined) min = min >= 0 ? Math.max(0, min - span * 0.08) : min - span * 0.1;
      if (props.yMax === undefined) max = max + span * 0.1;
    }
    return { min, max };
  });

  const yTickValueAt = (slot: number) => {
    const { min, max } = bounds();
    return min + ((max - min) * slot) / (Y_TICK_SLOTS.length - 1);
  };

  const pad = createMemo(() => {
    const { min, max } = bounds();
    const maxChars = Math.max(
      3,
      ...Y_TICK_SLOTS.map((slot) => formatChartTick(yTickValueAt(slot), min, max, props.yUnit).length)
    );
    const left = Math.max(38, Math.min(58, Math.round(maxChars * 7.2 + 12)));
    return { top: 14, right: 10, bottom: 26, left };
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

  const xTickIndices = createMemo(() => {
    const maxLabelChars = props.labels.reduce((m, s) => Math.max(m, s.length), 3);
    const dynamicSpacing = Math.max(chartBox.isCompact() ? 78 : 88, Math.round(maxLabelChars * 7.8 + 18));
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
                                : formatReadoutValue(v()!, s.unit ?? props.yUnit ?? "", chartBox.isCompact())}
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
        {/* Horizontal Grid & Y Axis (stable slot identity) */}
        <For each={Y_TICK_SLOTS}>
          {(slot) => {
            const val = () => yTickValueAt(slot);
            const y = () => yAt(val());
            const label = () => {
              const { min, max } = bounds();
              return formatChartTick(val(), min, max, props.yUnit);
            };
            return (
              <g>
                <line
                  x1={pad().left}
                  x2={width() - pad().right}
                  y1={y()}
                  y2={y()}
                  stroke="var(--pd-color-chart-grid)"
                  stroke-width="1"
                />
                <text
                  x={pad().left - 7}
                  y={y() + 4}
                  text-anchor="end"
                  fill="var(--pd-color-chart-axis)"
                  font-size="12"
                  class="num"
                >
                  {label()}
                </text>
              </g>
            );
          }}
        </For>

        {/* Reference Lines */}
        <Show when={props.referenceLines}>
          {(lines) => (
            <For each={lines()}>
              {(refLine) => {
                const inBounds = () => {
                  const { min, max } = bounds();
                  return refLine.value >= min && refLine.value <= max;
                };
                const y = () => yAt(refLine.value);
                return (
                  <Show when={inBounds()}>
                    <g>
                      <line
                        x1={pad().left}
                        x2={width() - pad().right}
                        y1={y()}
                        y2={y()}
                        stroke={refLine.color}
                        stroke-dasharray="4 4"
                        stroke-width="1.2"
                        opacity="0.85"
                      />
                      <Show when={refLine.label}>
                        <text
                          x={width() - pad().right - 2}
                          y={y() - 5}
                          text-anchor="end"
                          fill={refLine.color}
                          stroke="var(--pd-color-bg)"
                          stroke-width="3"
                          paint-order="stroke"
                          stroke-linejoin="round"
                          font-size="12"
                          font-weight="600"
                        >
                          {refLine.label}
                        </text>
                      </Show>
                    </g>
                  </Show>
                );
              }}
            </For>
          )}
        </Show>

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
            return (
              <For each={series.values}>
                {(val, i) => (
                  <Show when={typeof val === "number" && Number.isFinite(val) && val > 0}>
                    <rect
                      x={xAt(i()) - barW() / 2}
                      y={yAt(val!)}
                      width={barW()}
                      height={Math.max(1, baseY() - yAt(val!))}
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
          {(series) => (
            <g>
              <Show when={series.kind === "area"}>
                <path
                  d={buildChartAreaPath(series.values, xAt, yAt, pad().top + plotH())}
                  fill={series.color}
                  opacity={series.fillOpacity ?? 0.16}
                />
              </Show>
              <path
                d={buildChartLinePath(series.values, xAt, yAt)}
                fill="none"
                stroke={series.color}
                stroke-width={series.strokeWidth ?? 2}
                stroke-dasharray={series.dashed ? "5 4" : undefined}
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </g>
          )}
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

        {/* Active Crosshair & Dots (handles index 0 properly) */}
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
                          cy={yAt(v()!)}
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
