import { createMemo, createSignal, For, Show } from "solid-js";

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
}

export interface ChartBand {
  readonly label: string;
  readonly color: string;
  readonly lower: readonly (number | null)[];
  readonly upper: readonly (number | null)[];
  readonly opacity?: number;
}

export interface ReferenceLineSpec {
  readonly value: number;
  readonly color: string;
  readonly label?: string;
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

export function WeatherSvgChart(props: WeatherSvgChartProps) {
  const [hoverIdx, setHoverIdx] = createSignal<number | null>(null);

  const width = 880;
  const height = () => props.height ?? 240;
  const pad = { top: 14, right: 18, bottom: 28, left: 52 };
  const plotW = width - pad.left - pad.right;
  const plotH = () => height() - pad.top - pad.bottom;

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
      for (const r of props.referenceLines) nums.push(r.value);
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

  const xAt = (i: number) => {
    const n = props.labels.length;
    if (n <= 1) return pad.left + plotW / 2;
    return pad.left + (i / (n - 1)) * plotW;
  };

  const yAt = (v: number) => {
    const { min, max } = bounds();
    const t = (v - min) / (max - min || 1);
    return pad.top + plotH() * (1 - t);
  };

  const yTicks = createMemo(() => {
    const { min, max } = bounds();
    const count = 4;
    return Array.from({ length: count + 1 }, (_, idx) => {
      const val = min + ((max - min) * idx) / count;
      return { val, y: yAt(val) };
    });
  });

  const xTickIndices = createMemo(() => {
    const n = props.labels.length;
    if (n === 0) return [];
    const maxTicks = 6;
    if (n <= maxTicks) return Array.from({ length: n }, (_, i) => i);
    const step = Math.ceil((n - 1) / (maxTicks - 1));
    const out: number[] = [];
    for (let i = 0; i < n; i += step) out.push(i);
    if (out[out.length - 1] !== n - 1) out.push(n - 1);
    return out;
  });

  const buildLinePath = (values: readonly (number | null)[]) => {
    let d = "";
    let penDown = false;
    values.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) {
        penDown = false;
        return;
      }
      const x = xAt(i).toFixed(1);
      const y = yAt(v).toFixed(1);
      d += penDown ? ` L ${x} ${y}` : ` M ${x} ${y}`;
      penDown = true;
    });
    return d.trim();
  };

  const buildAreaPath = (values: readonly (number | null)[]) => {
    const line = buildLinePath(values);
    if (!line) return "";
    const valid = values
      .map((v, i) => (v !== null && Number.isFinite(v) ? i : -1))
      .filter((i) => i >= 0);
    if (valid.length === 0) return "";
    const first = valid[0]!;
    const last = valid[valid.length - 1]!;
    const baseY = (pad.top + plotH()).toFixed(1);
    return `${line} L ${xAt(last).toFixed(1)} ${baseY} L ${xAt(first).toFixed(1)} ${baseY} Z`;
  };

  const buildBandPath = (band: ChartBand) => {
    const pts: Array<{ i: number; lo: number; hi: number }> = [];
    for (let i = 0; i < props.labels.length; i++) {
      const lo = band.lower[i];
      const hi = band.upper[i];
      if (typeof lo === "number" && typeof hi === "number" && Number.isFinite(lo) && Number.isFinite(hi)) {
        pts.push({ i, lo, hi });
      }
    }
    if (pts.length < 2) return "";
    const top = pts.map((p, idx) => `${idx === 0 ? "M" : "L"} ${xAt(p.i).toFixed(1)} ${yAt(p.hi).toFixed(1)}`).join(" ");
    const bottom = [...pts]
      .reverse()
      .map((p) => `L ${xAt(p.i).toFixed(1)} ${yAt(p.lo).toFixed(1)}`)
      .join(" ");
    return `${top} ${bottom} Z`;
  };

  const handlePointerMove = (e: PointerEvent & { currentTarget: SVGSVGElement }) => {
    const n = props.labels.length;
    if (n === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(pad.left, Math.min(pad.left + plotW, relX));
    const idx = n === 1 ? 0 : Math.round(((clamped - pad.left) / plotW) * (n - 1));
    setHoverIdx(Math.max(0, Math.min(n - 1, idx)));
  };

  const formatTick = (v: number) => {
    const { min, max } = bounds();
    const step = Math.abs(max - min) / 4;
    let decimals = 0;
    if (step < 0.02) decimals = 3;
    else if (step < 0.2) decimals = 2;
    else if (step < 2) decimals = 1;
    const rounded = decimals === 0 ? Math.round(v) : Number(v.toFixed(decimals));
    return `${rounded}${props.yUnit ?? ""}`;
  };

  return (
    <div class="relative w-full select-none">
      <svg
        viewBox={`0 0 ${width} ${height()}`}
        class="h-auto w-full overflow-visible"
        role="img"
        aria-label={props.ariaLabel ?? "Weather chart"}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHoverIdx(null)}
      >
        {/* Horizontal Grid & Y Axis */}
        <For each={yTicks()}>
          {(tick) => (
            <g>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={tick.y}
                y2={tick.y}
                stroke="var(--pd-color-chart-grid)"
                stroke-width="1"
              />
              <text
                x={pad.left - 8}
                y={tick.y + 3.5}
                text-anchor="end"
                fill="var(--pd-color-chart-axis)"
                font-size="11"
                class="num"
              >
                {formatTick(tick.val)}
              </text>
            </g>
          )}
        </For>

        {/* Reference Lines */}
        <Show when={props.referenceLines}>
          {(lines) => (
            <For each={lines()}>
              {(refLine) => {
                const y = () => yAt(refLine.value);
                return (
                  <g>
                    <line
                      x1={pad.left}
                      x2={width - pad.right}
                      y1={y()}
                      y2={y()}
                      stroke={refLine.color}
                      stroke-dasharray="4 4"
                      stroke-width="1.2"
                      opacity="0.8"
                    />
                    <Show when={refLine.label}>
                      <text
                        x={width - pad.right - 2}
                        y={y() - 4}
                        text-anchor="end"
                        fill={refLine.color}
                        font-size="9.5"
                        font-weight="600"
                      >
                        {refLine.label}
                      </text>
                    </Show>
                  </g>
                );
              }}
            </For>
          )}
        </Show>

        {/* Optional Ensemble / Spread Band */}
        <Show when={props.band}>
          {(b) => (
            <path
              d={buildBandPath(b())}
              fill={b().color}
              opacity={b().opacity ?? 0.22}
            />
          )}
        </Show>

        {/* Bar Series */}
        <For each={props.series.filter((s) => s.kind === "bar")}>
          {(series) => {
            const barW = () => Math.max(3, Math.min(18, (plotW / Math.max(1, props.labels.length)) * 0.55));
            const baseY = () => pad.top + plotH();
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
                  d={buildAreaPath(series.values)}
                  fill={series.color}
                  opacity={series.fillOpacity ?? 0.16}
                />
              </Show>
              <path
                d={buildLinePath(series.values)}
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
              font-size="11"
            >
              {props.labels[idx]}
            </text>
          )}
        </For>

        {/* Hover Crosshair & Dots */}
        <Show when={hoverIdx() !== null ? hoverIdx() : false}>
          {(idxAccessor) => {
            const idx = () => idxAccessor() as number;
            const x = () => xAt(idx());
            return (
              <g>
                <line
                  x1={x()}
                  x2={x()}
                  y1={pad.top}
                  y2={pad.top + plotH()}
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
                          r="3.5"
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

      {/* Interactive Tooltip Readout */}
      <Show when={hoverIdx() !== null ? hoverIdx() : false}>
        {(idxAccessor) => {
          const idx = () => idxAccessor() as number;
          return (
            <div class="pointer-events-none mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-strong bg-surface-elevated/95 px-3 py-1.5 text-xs shadow-sm">
              <span class="font-semibold text-text">{props.labels[idx()]}</span>
              <div class="flex flex-wrap items-center gap-3">
                <For each={props.series}>
                  {(s) => {
                    const v = () => s.values[idx()];
                    return (
                      <Show when={typeof v() === "number" && Number.isFinite(v())}>
                        <span class="num inline-flex items-center gap-1.5 text-text-secondary">
                          <span
                            class="inline-block h-2 w-2 rounded-full"
                            style={{ background: s.color }}
                          />
                          <span>{s.label}:</span>
                          <strong class="font-semibold text-text">
                            {Number(v()!.toFixed(2))}
                            {s.unit ?? props.yUnit ?? ""}
                          </strong>
                        </span>
                      </Show>
                    );
                  }}
                </For>
              </div>
            </div>
          );
        }}
      </Show>
    </div>
  );
}
