import { formatChartTick } from "@apadgett/design/charts";
import { useChartContext } from "@apadgett/design/solid/charts";
import { createEffect, For, Show, untrack } from "solid-js";
import { X } from "@/components/ui/Icons";
import { type AxisBounds, formatReadoutValue, tickValueAtSlot, Y_TICK_SLOTS } from "./chart-bounds";
import type { ChartBand, ChartSeries, ReferenceLineSpec, VerticalMarkerSpec } from "./chart-types";

function formatSeriesLiveValue(
  series: ChartSeries,
  index: number,
  yUnit: string | undefined,
  yRightUnit: string | undefined,
  isCompact: boolean
): string | null {
  const v = series.values[index];
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const fallbackUnit = series.yAxis === "right" ? (yRightUnit ?? "") : (yUnit ?? "");
  const formatted = series.formatValue
    ? series.formatValue(v, index)
    : formatReadoutValue(v, series.unit ?? fallbackUnit, isCompact);
  return `${series.label} ${formatted}`;
}

export function formatChartLiveAnnouncement(input: {
  readonly labels: readonly string[];
  readonly series: readonly ChartSeries[];
  readonly readoutNotes?: readonly (string | null | undefined)[];
  readonly yUnit?: string;
  readonly yRightUnit?: string;
  readonly activeIndex: number | null;
  readonly isCompact: boolean;
}): string {
  const idx = input.activeIndex;
  if (idx === null || idx < 0 || idx >= input.labels.length) return "";
  const parts: string[] = [];
  if (input.labels[idx]) parts.push(input.labels[idx]!);
  const note = input.readoutNotes?.[idx];
  if (note) parts.push(note);
  for (const s of input.series) {
    const entry = formatSeriesLiveValue(s, idx, input.yUnit, input.yRightUnit, input.isCompact);
    if (entry) parts.push(entry);
  }
  return parts.join(", ");
}

/**
 * Fixed-height zero-CLS legend and live hover/pinned scrub readout strip reading
 * directly from `@apadgett/design/solid/charts` `<ChartFrame>` context.
 */
export function WeatherChartReadout(props: {
  readonly series: readonly ChartSeries[];
  readonly band?: ChartBand;
  readonly readoutNotes?: readonly (string | null | undefined)[];
  readonly yUnit?: string;
  readonly yRightUnit?: string;
}) {
  const ctx = useChartContext();

  // Guard out-of-bounds hoverIdx whenever a chart series dynamically shrinks (e.g. 48h -> day)
  createEffect(
    () => ctx.count(),
    (len) => {
      const idx = untrack(ctx.hoverIdx);
      if (idx !== null && (len <= 0 || idx >= len)) {
        ctx.clearScrub();
      }
    }
  );

  const activeIndex = () => {
    const idx = ctx.hoverIdx();
    return idx !== null && idx >= 0 && idx < ctx.count() ? idx : null;
  };

  return (
    <div class="flex h-[44px] min-h-[44px] items-center justify-between gap-2 text-xs sm:h-[28px] sm:min-h-[28px]">
      <Show
        when={activeIndex() !== null ? { idx: activeIndex()! } : null}
        fallback={
          <div class="scroll-strip flex min-w-0 flex-1 flex-nowrap items-center gap-x-3 overflow-x-auto whitespace-nowrap text-muted">
            <For each={props.series}>
              {(s) => (
                <span class="inline-flex shrink-0 items-center gap-1.5">
                  <svg class="h-2 w-2 shrink-0" viewBox="0 0 8 8" aria-hidden="true">
                    <circle cx="4" cy="4" r="4" fill={s.color} />
                  </svg>
                  <span>{s.label}</span>
                </span>
              )}
            </For>
            <Show when={props.band && props.band.showInLegend !== false ? props.band : null}>
              {(b) => (
                <span class="inline-flex shrink-0 items-center gap-1.5">
                  <svg class="h-2 w-3 shrink-0" viewBox="0 0 12 8" aria-hidden="true">
                    <rect width="12" height="8" rx="2" fill={b().color} opacity="0.45" />
                  </svg>
                  <span>{b().label}</span>
                </span>
              )}
            </Show>
          </div>
        }
      >
        {(pt) => {
          const idx = () => pt().idx;
          const note = () => props.readoutNotes?.[idx()] ?? null;
          return (
            <>
              <div class="scroll-strip flex min-w-0 flex-1 flex-nowrap items-center gap-x-2.5 overflow-x-auto whitespace-nowrap">
                <span class="shrink-0 font-semibold text-text">{ctx.labels()[idx()]}</span>
                <Show when={note()}>{(n) => <span class="shrink-0 text-muted">{n()}</span>}</Show>
                <For each={props.series}>
                  {(s) => {
                    const v = () => s.values[idx()];
                    const fallbackUnit = () =>
                      s.yAxis === "right" ? (props.yRightUnit ?? "") : (props.yUnit ?? "");
                    return (
                      <Show when={typeof v() === "number" && Number.isFinite(v())}>
                        <span class="num inline-flex shrink-0 items-center gap-1 text-text-secondary">
                          <svg class="h-2 w-2 shrink-0" viewBox="0 0 8 8" aria-hidden="true">
                            <circle cx="4" cy="4" r="4" fill={s.color} />
                          </svg>
                          <span>{s.label}</span>
                          <strong class="font-semibold text-text">
                            {s.formatValue
                              ? s.formatValue(v()!, idx())
                              : formatReadoutValue(v()!, s.unit ?? fallbackUnit(), ctx.isCompact())}
                          </strong>
                        </span>
                      </Show>
                    );
                  }}
                </For>
              </div>
              <Show when={ctx.pinned()}>
                <button
                  type="button"
                  onClick={() => ctx.clearScrub()}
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
  );
}

/**
 * Renders meteorology-specific SVG overlays inside `<ChartPlot>`: optional
 * right-hand Y-axis ticks, hourly bar series (precip/snow rate), reference lines
 * (32°F freezing threshold), vertical markers ("Now"), and right-axis active dots.
 */
export function WeatherChartSvgExtras(props: {
  readonly rightBounds: AxisBounds;
  readonly hasRightAxis: boolean;
  readonly yRightUnit?: string;
  readonly barSeries: readonly ChartSeries[];
  readonly referenceLines?: readonly ReferenceLineSpec[];
  readonly verticalMarkers?: readonly VerticalMarkerSpec[];
}) {
  const ctx = useChartContext();
  const baseY = () => ctx.topPad() + ctx.plotH();
  const mapRightY = (v: number) => {
    const b = props.rightBounds;
    return ctx.topPad() + ctx.plotH() * (1 - (v - b.min) / (b.max - b.min || 1));
  };

  return (
    <g>
      <Show when={props.hasRightAxis}>
        <For each={Y_TICK_SLOTS}>
          {(slot) => {
            const leftVal = () =>
              ctx.yMin() + ((ctx.yMax() - ctx.yMin()) * slot) / (Y_TICK_SLOTS.length - 1);
            const y = () => ctx.yAt(leftVal());
            const label = () =>
              formatChartTick(
                tickValueAtSlot(props.rightBounds, slot),
                props.rightBounds.min,
                props.rightBounds.max,
                props.yRightUnit
              );
            return (
              <text
                x={ctx.width() - ctx.rightPad() + 7}
                y={y() + 4}
                text-anchor="start"
                fill="var(--pd-color-chart-axis)"
                font-size="12"
                class="num"
              >
                {label()}
              </text>
            );
          }}
        </For>
      </Show>

      <For each={props.barSeries}>
        {(series) => {
          const barW = () =>
            Math.max(3, Math.min(18, (ctx.plotW() / Math.max(1, ctx.count())) * 0.55));
          const mapY = (v: number) => (series.yAxis === "right" ? mapRightY(v) : ctx.yAt(v));
          return (
            <For each={series.values}>
              {(val, i) => (
                <Show when={typeof val === "number" && Number.isFinite(val) && val > 0}>
                  <rect
                    x={ctx.xAt(i()) - barW() / 2}
                    y={mapY(val!)}
                    width={barW()}
                    height={Math.max(1, baseY() - mapY(val!))}
                    rx="2.5"
                    fill={series.color}
                    opacity={series.fillOpacity ?? 0.6}
                  />
                </Show>
              )}
            </For>
          );
        }}
      </For>

      <Show when={props.referenceLines}>
        {(lines) => (
          <For each={lines()}>
            {(refLine) => {
              const inBounds = () => refLine.value >= ctx.yMin() && refLine.value <= ctx.yMax();
              const y = () => ctx.yAt(refLine.value);
              return (
                <Show when={inBounds()}>
                  <g>
                    <line
                      x1={ctx.leftPad()}
                      x2={ctx.width() - ctx.rightPad()}
                      y1={y()}
                      y2={y()}
                      stroke={refLine.color}
                      stroke-dasharray="4 4"
                      stroke-width="1.2"
                      opacity="0.85"
                    />
                    <Show when={refLine.label}>
                      <text
                        x={ctx.width() - ctx.rightPad() - 2}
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

      <Show when={props.verticalMarkers}>
        {(markers) => (
          <For each={markers()}>
            {(marker) => {
              const valid = () => marker.index >= 0 && marker.index < ctx.count();
              const x = () => ctx.xAt(marker.index);
              const anchor = () =>
                marker.index <= 1 ? "start" : marker.index >= ctx.count() - 2 ? "end" : "middle";
              return (
                <Show when={valid()}>
                  <g>
                    <line
                      x1={x()}
                      x2={x()}
                      y1={ctx.topPad()}
                      y2={baseY()}
                      stroke={marker.color}
                      stroke-dasharray="3 3"
                      stroke-width="1.25"
                      opacity="0.8"
                    />
                    <Show when={marker.label}>
                      <text
                        x={x()}
                        y={ctx.topPad() + 11}
                        text-anchor={anchor()}
                        fill={marker.color}
                        stroke="var(--pd-color-bg)"
                        stroke-width="3"
                        paint-order="stroke"
                        stroke-linejoin="round"
                        font-size="12"
                        font-weight="600"
                      >
                        {marker.label}
                      </text>
                    </Show>
                  </g>
                </Show>
              );
            }}
          </For>
        )}
      </Show>

      <Show when={ctx.hoverIdx() !== null && props.barSeries.length > 0}>
        <For each={props.barSeries}>
          {(series) => {
            const idx = () => ctx.hoverIdx()!;
            const v = () => series.values[idx()];
            const mapY = (val: number) =>
              series.yAxis === "right" ? mapRightY(val) : ctx.yAt(val);
            return (
              <Show when={typeof v() === "number" && Number.isFinite(v()) && v()! > 0}>
                <circle
                  cx={ctx.xAt(idx())}
                  cy={mapY(v()!)}
                  r="4"
                  fill={series.color}
                  stroke="var(--pd-color-chart-dot-stroke)"
                  stroke-width="1.5"
                />
              </Show>
            );
          }}
        </For>
      </Show>
    </g>
  );
}
