import { For, Show } from "solid-js";
import { type AxisBounds, tickValueAtSlot, Y_TICK_SLOTS } from "./chart-bounds";
import type { ReferenceLineSpec, VerticalMarkerSpec } from "./chart-types";
import { formatChartTick } from "./chart-utils";

interface SvgAxesLayerProps {
  readonly width: number;
  readonly pad: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly bounds: AxisBounds;
  readonly rightBounds: AxisBounds;
  readonly hasRightAxis: boolean;
  readonly yUnit?: string;
  readonly yRightUnit?: string;
  readonly yAt: (v: number) => number;
  readonly bottomY?: number;
  readonly labelsCount?: number;
  readonly xAt?: (i: number) => number;
  readonly referenceLines?: readonly ReferenceLineSpec[];
  readonly verticalMarkers?: readonly VerticalMarkerSpec[];
}

export function SvgAxesLayer(props: SvgAxesLayerProps) {
  return (
    <>
      {/* Horizontal Grid & Primary/Secondary Y Axes */}
      <For each={Y_TICK_SLOTS}>
        {(slot) => {
          const val = () => tickValueAtSlot(props.bounds, slot);
          const y = () => props.yAt(val());
          const leftLabel = () =>
            formatChartTick(val(), props.bounds.min, props.bounds.max, props.yUnit);
          const rightLabel = () =>
            formatChartTick(
              tickValueAtSlot(props.rightBounds, slot),
              props.rightBounds.min,
              props.rightBounds.max,
              props.yRightUnit
            );
          return (
            <g>
              <line
                x1={props.pad.left}
                x2={props.width - props.pad.right}
                y1={y()}
                y2={y()}
                stroke="var(--pd-color-chart-grid)"
                stroke-width="1"
              />
              <text
                x={props.pad.left - 7}
                y={y() + 4}
                text-anchor="end"
                fill="var(--pd-color-chart-axis)"
                font-size="12"
                class="num"
              >
                {leftLabel()}
              </text>
              <Show when={props.hasRightAxis}>
                <text
                  x={props.width - props.pad.right + 7}
                  y={y() + 4}
                  text-anchor="start"
                  fill="var(--pd-color-chart-axis)"
                  font-size="12"
                  class="num"
                >
                  {rightLabel()}
                </text>
              </Show>
            </g>
          );
        }}
      </For>

      {/* Reference Lines */}
      <Show when={props.referenceLines}>
        {(lines) => (
          <For each={lines()}>
            {(refLine) => {
              const inBounds = () =>
                refLine.value >= props.bounds.min && refLine.value <= props.bounds.max;
              const y = () => props.yAt(refLine.value);
              return (
                <Show when={inBounds()}>
                  <g>
                    <line
                      x1={props.pad.left}
                      x2={props.width - props.pad.right}
                      y1={y()}
                      y2={y()}
                      stroke={refLine.color}
                      stroke-dasharray="4 4"
                      stroke-width="1.2"
                      opacity="0.85"
                    />
                    <Show when={refLine.label}>
                      <text
                        x={props.width - props.pad.right - 2}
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

      {/* Vertical Markers (e.g., Today's "Now" line) */}
      <Show when={props.verticalMarkers && props.xAt && props.bottomY !== undefined}>
        <For each={props.verticalMarkers ?? []}>
          {(marker) => {
            const valid = () => marker.index >= 0 && marker.index < (props.labelsCount ?? 0);
            const x = () => props.xAt!(marker.index);
            const anchor = () => {
              const count = props.labelsCount ?? 0;
              if (marker.index <= 1) return "start";
              if (count > 0 && marker.index >= count - 2) return "end";
              return "middle";
            };
            return (
              <Show when={valid()}>
                <g>
                  <line
                    x1={x()}
                    x2={x()}
                    y1={props.pad.top}
                    y2={props.bottomY!}
                    stroke={marker.color}
                    stroke-dasharray="3 3"
                    stroke-width="1.25"
                    opacity="0.8"
                  />
                  <Show when={marker.label}>
                    <text
                      x={x()}
                      y={props.pad.top + 11}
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
      </Show>
    </>
  );
}
