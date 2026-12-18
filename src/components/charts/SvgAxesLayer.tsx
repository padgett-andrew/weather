import { For, Show } from "solid-js";
import { type AxisBounds, tickValueAtSlot, Y_TICK_SLOTS } from "./chart-bounds";
import type { ReferenceLineSpec } from "./chart-types";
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
  readonly referenceLines?: readonly ReferenceLineSpec[];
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
    </>
  );
}
