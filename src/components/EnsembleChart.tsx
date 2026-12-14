"use client";

import { useMemo, useState } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Layers } from "lucide-react";
import {
  formatShortHour,
  type EnsembleApiResponse,
} from "@/lib/types/dashboard";
import {
  InfoHint,
  SegmentedControl,
  useChartTheme,
} from "@/components/ui/Primitives";

interface EnsembleChartProps {
  readonly ensemble: EnsembleApiResponse | null;
  readonly loading: boolean;
  readonly onExplain?: () => void;
}

type MetricMode = "snow" | "qpf";

export function EnsembleChart({
  ensemble,
  loading,
  onExplain,
}: EnsembleChartProps) {
  const [mode, setMode] = useState<MetricMode>("qpf");
  const ct = useChartTheme();

  const chartData = useMemo(() => {
    if (!ensemble) return [];
    return ensemble.hourly
      .filter((_, idx) => idx % 2 === 0)
      .map((pt) => {
        const band =
          mode === "snow" ? pt.cumulativeSnowIn : pt.cumulativePrecipIn;
        return {
          label: formatShortHour(pt.validTime),
          p10: band.p10,
          p50: band.p50,
          p90: band.p90,
          agreementPct: pt.agreementPct,
        };
      });
  }, [ensemble, mode]);

  if (loading && !ensemble) {
    return (
      <div className="h-80 animate-pulse rounded-2xl border border-border bg-surface/70" />
    );
  }

  const h72 = ensemble?.windows.h72;
  const band72 = mode === "snow" ? h72?.snowIn : h72?.qpfIn;

  return (
    <section className="sanctuary-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-teal-bright" />
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="font-display text-base font-semibold tracking-tight text-text">
                72h Ensemble Spread (P10 / P50 / P90)
              </h2>
              {onExplain && (
                <InfoHint
                  label="How to read P10, P50, and P90 ensemble fan charts"
                  onClick={onExplain}
                />
              )}
            </div>
            <p className="text-xs text-muted">
              {ensemble?.totalMembers ?? 0} members across GEFS, ECMWF &amp; ICON —
              boom vs. bust range
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {band72 && (
            <div className="num hidden items-center gap-2.5 text-xs sm:flex">
              <span className="text-muted">
                P10 <strong className="text-text">{band72.p10 ?? "—"}&quot;</strong>
              </span>
              <span className="text-muted">
                P50{" "}
                <strong className="text-accent-bright">
                  {band72.p50 ?? "—"}&quot;
                </strong>
              </span>
              <span className="text-muted">
                P90{" "}
                <strong className="text-amber-bright">
                  {band72.p90 ?? "—"}&quot;
                </strong>
              </span>
            </div>
          )}

          <SegmentedControl
            value={mode}
            onChange={setMode}
            ariaLabel="Ensemble variable"
            options={[
              { value: "qpf", label: "QPF (in)" },
              { value: "snow", label: "Snow (in)" },
            ]}
          />
        </div>
      </div>

      <div className="mt-4 h-64 w-full">
        {chartData.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-muted">
            No ensemble time series available.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartData}
              margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
            >
              <CartesianGrid stroke={ct.grid} strokeDasharray="3 3" />
              <XAxis
                dataKey="label"
                tick={{ fill: ct.axis, fontSize: 10 }}
                minTickGap={36}
                interval="preserveStartEnd"
              />
              <YAxis
                yAxisId="left"
                tick={{ fill: ct.axis, fontSize: 10 }}
                unit='"'
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                domain={[0, 100]}
                tick={{ fill: ct.muted, fontSize: 10 }}
                unit="%"
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: ct.tooltipBg,
                  borderColor: ct.tooltipBorder,
                  color: ct.tooltipText,
                  borderRadius: "12px",
                  fontSize: "12px",
                }}
              />
              <Bar
                yAxisId="right"
                dataKey="agreementPct"
                name="Hourly Agreement %"
                fill={ct.accent}
                fillOpacity={0.18}
                barSize={8}
              />
              <Area
                yAxisId="left"
                type="monotone"
                dataKey="p90"
                name="P90 (Boom)"
                stroke={ct.amber}
                strokeWidth={1.6}
                strokeDasharray="4 3"
                fill={ct.amber}
                fillOpacity={0.12}
                connectNulls
              />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="p50"
                name="P50 (Median)"
                stroke={ct.teal}
                strokeWidth={2.5}
                dot={false}
                connectNulls
              />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="p10"
                name="P10 (Bust)"
                stroke={ct.muted}
                strokeWidth={1.5}
                strokeDasharray="2 2"
                dot={false}
                connectNulls
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}
