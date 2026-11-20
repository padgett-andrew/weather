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

interface EnsembleChartProps {
  readonly ensemble: EnsembleApiResponse | null;
  readonly loading: boolean;
}

type MetricMode = "snow" | "qpf";

export function EnsembleChart({ ensemble, loading }: EnsembleChartProps) {
  const [mode, setMode] = useState<MetricMode>("snow");

  const chartData = useMemo(() => {
    if (!ensemble) return [];
    // Sample every 2 hours for a crisp 72h fan chart
    return ensemble.hourly
      .filter((_, idx) => idx % 2 === 0)
      .map((pt) => {
        const band = mode === "snow" ? pt.cumulativeSnowIn : pt.cumulativePrecipIn;
        const p10 = band.p10 ?? 0;
        const p90 = band.p90 ?? 0;
        return {
          label: formatShortHour(pt.validTime),
          p10: band.p10,
          p50: band.p50,
          p90: band.p90,
          spreadRange: band.p10 !== null && band.p90 !== null ? [p10, p90] : null,
          agreementPct: pt.agreementPct,
        };
      });
  }, [ensemble, mode]);

  if (loading && !ensemble) {
    return (
      <div className="h-80 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
    );
  }

  const h72 = ensemble?.windows.h72;
  const band72 = mode === "snow" ? h72?.snowIn : h72?.qpfIn;
  const unit = mode === "snow" ? '"' : '"';

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-cyan-400" />
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-cyan-300">
              72h Ensemble Spread (P10 / P50 / P90)
            </h2>
            <p className="text-xs text-slate-400">
              {ensemble?.totalMembers ?? 0} members across GEFS, ECMWF &amp; ICON — boom/bust range
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {band72 && (
            <div className="hidden items-center gap-2 font-mono text-xs sm:flex">
              <span className="text-slate-400">
                P10 <strong className="text-slate-200">{band72.p10 ?? "—"}{unit}</strong>
              </span>
              <span className="text-slate-400">
                P50 <strong className="text-cyan-300">{band72.p50 ?? "—"}{unit}</strong>
              </span>
              <span className="text-slate-400">
                P90 <strong className="text-amber-300">{band72.p90 ?? "—"}{unit}</strong>
              </span>
            </div>
          )}
          <div className="flex rounded-lg border border-slate-800 bg-slate-950/60 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode("snow")}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                mode === "snow"
                  ? "bg-cyan-500/20 text-cyan-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Snow (in)
            </button>
            <button
              type="button"
              onClick={() => setMode("qpf")}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                mode === "qpf"
                  ? "bg-sky-500/20 text-sky-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              QPF (in)
            </button>
          </div>
        </div>
      </div>

      <div className="mt-4 h-64 w-full">
        {chartData.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-slate-500">
            No ensemble time series available.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartData}
              margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
            >
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
              <XAxis
                dataKey="label"
                tick={{ fill: "#94a3b8", fontSize: 10 }}
                minTickGap={36}
                interval="preserveStartEnd"
              />
              <YAxis
                yAxisId="left"
                tick={{ fill: "#94a3b8", fontSize: 10 }}
                unit='"'
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                domain={[0, 100]}
                tick={{ fill: "#64748b", fontSize: 10 }}
                unit="%"
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
              />
              <Bar
                yAxisId="right"
                dataKey="agreementPct"
                name="Hourly Agreement %"
                fill="#38bdf8"
                fillOpacity={0.18}
                barSize={8}
              />
              <Area
                yAxisId="left"
                type="monotone"
                dataKey="p90"
                name="P90 (Boom)"
                stroke="#f59e0b"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                fill="#f59e0b"
                fillOpacity={0.12}
                connectNulls
              />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="p50"
                name="P50 (Median)"
                stroke="#22d3ee"
                strokeWidth={2.5}
                dot={false}
                connectNulls
              />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="p10"
                name="P10 (Bust)"
                stroke="#94a3b8"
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
