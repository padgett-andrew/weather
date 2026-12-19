import { For, Show } from "solid-js";
import { X } from "@/components/ui/Icons";
import { formatReadoutValue } from "./chart-bounds";
import type { ChartBand, ChartSeries } from "./chart-types";
import { buildChartAreaPath, buildChartLinePath } from "./chart-utils";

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

function formatChartLiveAnnouncement(input: {
  readonly labels: readonly string[];
  readonly series: readonly ChartSeries[];
  readonly readoutNotes?: readonly (string | null | undefined)[];
  readonly yUnit?: string;
  readonly yRightUnit?: string;
  readonly activeIndex: number | null;
  readonly isCompact: boolean;
}): string {
  const idx = input.activeIndex;
  if (idx === null) return "";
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

export function ChartLegendReadout(props: {
  readonly labels: readonly string[];
  readonly series: readonly ChartSeries[];
  readonly band?: ChartBand;
  readonly readoutNotes?: readonly (string | null | undefined)[];
  readonly yUnit?: string;
  readonly yRightUnit?: string;
  readonly activeIndex: number | null;
  readonly isCompact: boolean;
  readonly pinned: boolean;
  readonly onClearPin: () => void;
}) {
  return (
    <div class="mb-2 flex h-[44px] min-h-[44px] items-center justify-between gap-2 text-xs sm:h-[28px] sm:min-h-[28px]">
      <span class="sr-only" aria-live="polite" aria-atomic="true">
        {formatChartLiveAnnouncement(props)}
      </span>
      <Show
        when={props.activeIndex !== null ? { idx: props.activeIndex } : null}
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
                <span class="shrink-0 font-semibold text-text">{props.labels[idx()]}</span>
                <Show when={note()}>{(n) => <span class="shrink-0 text-muted">{n()}</span>}</Show>
                <For each={props.series}>
                  {(s) => {
                    const v = () => s.values[idx()];
                    const fallbackUnit =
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
                              : formatReadoutValue(v()!, s.unit ?? fallbackUnit, props.isCompact)}
                          </strong>
                        </span>
                      </Show>
                    );
                  }}
                </For>
              </div>
              <Show when={props.pinned}>
                <button
                  type="button"
                  onClick={() => props.onClearPin()}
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

export function ChartSeriesLayer(props: {
  readonly labelsCount: number;
  readonly series: readonly ChartSeries[];
  readonly plotW: number;
  readonly baseY: number;
  readonly xAt: (i: number) => number;
  readonly yMapper: (series: ChartSeries) => (v: number) => number;
}) {
  return (
    <>
      <For each={props.series.filter((s) => s.kind === "bar")}>
        {(series) => {
          const barW = () =>
            Math.max(3, Math.min(18, (props.plotW / Math.max(1, props.labelsCount)) * 0.55));
          const mapY = (v: number) => props.yMapper(series)(v);
          return (
            <For each={series.values}>
              {(val, i) => (
                <Show when={typeof val === "number" && Number.isFinite(val) && val > 0}>
                  <rect
                    x={props.xAt(i()) - barW() / 2}
                    y={mapY(val!)}
                    width={barW()}
                    height={Math.max(1, props.baseY - mapY(val!))}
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

      <For each={props.series.filter((s) => s.kind !== "bar")}>
        {(series) => {
          const mapY = (v: number) => props.yMapper(series)(v);
          return (
            <g>
              <Show when={series.kind === "area"}>
                <path
                  d={buildChartAreaPath(series.values, props.xAt, mapY, props.baseY)}
                  fill={series.color}
                  opacity={series.fillOpacity ?? 0.16}
                />
              </Show>
              <path
                d={buildChartLinePath(series.values, props.xAt, mapY)}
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
    </>
  );
}

export function ChartCrosshairOverlay(props: {
  readonly activeIndex: number | null;
  readonly series: readonly ChartSeries[];
  readonly topY: number;
  readonly bottomY: number;
  readonly xAt: (i: number) => number;
  readonly yMapper: (series: ChartSeries) => (v: number) => number;
}) {
  return (
    <Show when={props.activeIndex !== null ? { idx: props.activeIndex } : null}>
      {(pt) => {
        const idx = () => pt().idx;
        const x = () => props.xAt(idx());
        return (
          <g>
            <line
              x1={x()}
              x2={x()}
              y1={props.topY}
              y2={props.bottomY}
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
                      cy={props.yMapper(s)(v()!)}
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
  );
}

export function ChartXAxisLabels(props: {
  readonly labels: readonly string[];
  readonly tickIndices: readonly number[];
  readonly height: number;
  readonly xAt: (i: number) => number;
}) {
  return (
    <For each={props.tickIndices}>
      {(idx) => (
        <text
          x={props.xAt(idx)}
          y={props.height - 6}
          text-anchor={idx === 0 ? "start" : idx === props.labels.length - 1 ? "end" : "middle"}
          fill="var(--pd-color-chart-axis)"
          font-size="12"
        >
          {props.labels[idx]}
        </text>
      )}
    </For>
  );
}
