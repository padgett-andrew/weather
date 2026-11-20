"use client";

import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { GitCompare } from "lucide-react";
import {
  formatShortHour,
  type ModelsApiResponse,
} from "@/lib/types/dashboard";

interface ModelComparisonProps {
  readonly modelsData: ModelsApiResponse | null;
  readonly loading: boolean;
}

const MODEL_COLORS: Record<string, string> = {
  ncep_nbm_conus: "#38bdf8",
  ncep_hrrr_conus: "#f43f5e",
  gfs_seamless: "#10b981",
  ecmwf_ifs025: "#f59e0b",
  icon_seamless: "#a78bfa",
};

export function ModelComparison({
  modelsData,
  loading,
}: ModelComparisonProps) {
  const [chartVar, setChartVar] = useState<"temp" | "precip">("temp");

  const chartData = useMemo(() => {
    if (!modelsData || modelsData.times.length === 0) return [];
    return modelsData.times
      .filter((_, idx) => idx % 2 === 0)
      .map((t, sampledIdx) => {
        const idx = sampledIdx * 2;
        const row: Record<string, string | number | null> = {
          label: formatShortHour(t),
        };
        for (const m of modelsData.models) {
          if (m.status !== "ok") continue;
          row[m.modelId] =
            chartVar === "temp"
              ? (m.hourlyTempF[idx] ?? null)
              : (m.hourlyPrecipIn[idx] ?? null);
        }
        return row;
      });
  }, [modelsData, chartVar]);

  if (loading && !modelsData) {
    return (
      <div className="h-80 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
    );
  }

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <GitCompare className="h-4 w-4 text-violet-400" />
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-violet-300">
              Multi-Model Guidance Comparison
            </h2>
            <p className="text-xs text-slate-400">
              NOAA NBM · HRRR · GFS · ECMWF IFS · ICON side-by-side
            </p>
          </div>
        </div>

        <div className="flex rounded-lg border border-slate-800 bg-slate-950/60 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setChartVar("temp")}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              chartVar === "temp"
                ? "bg-violet-500/20 text-violet-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Temp (°F)
          </button>
          <button
            type="button"
            onClick={() => setChartVar("precip")}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              chartVar === "precip"
                ? "bg-sky-500/20 text-sky-300"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Hourly QPF (in)
          </button>
        </div>
      </div>

      {/* Comparison Table */}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left font-mono text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <th className="pb-2 pr-3 font-sans">Model</th>
              <th className="pb-2 px-2 text-right">24h QPF</th>
              <th className="pb-2 px-2 text-right">48h QPF</th>
              <th className="pb-2 px-2 text-right">24h Snow</th>
              <th className="pb-2 px-2 text-right">48h Snow</th>
              <th className="pb-2 px-2 text-right">24h Min/Max</th>
              <th className="pb-2 px-2 text-right">Max Gust</th>
              <th className="pb-2 pl-2 text-right">Peak CAPE</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {(modelsData?.models ?? []).map((m) => (
              <tr key={m.modelId} className="hover:bg-slate-800/30">
                <td className="py-2 pr-3 font-sans font-medium text-slate-200">
                  <span className="inline-flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: MODEL_COLORS[m.modelId] ?? "#94a3b8",
                      }}
                    />
                    {m.label}
                    {m.status === "degraded" && (
                      <span className="rounded bg-amber-500/15 px-1 text-[10px] text-amber-300">
                        off
                      </span>
                    )}
                  </span>
                </td>
                <td className="py-2 px-2 text-right text-slate-200">
                  {m.qpf24hIn !== null ? `${m.qpf24hIn.toFixed(2)}"` : "—"}
                </td>
                <td className="py-2 px-2 text-right text-slate-300">
                  {m.qpf48hIn !== null ? `${m.qpf48hIn.toFixed(2)}"` : "—"}
                </td>
                <td className="py-2 px-2 text-right text-cyan-300">
                  {m.snow24hIn !== null ? `${m.snow24hIn.toFixed(1)}"` : "—"}
                </td>
                <td className="py-2 px-2 text-right text-cyan-200">
                  {m.snow48hIn !== null ? `${m.snow48hIn.toFixed(1)}"` : "—"}
                </td>
                <td className="py-2 px-2 text-right text-slate-300">
                  {m.minTemp24hF !== null && m.maxTemp24hF !== null
                    ? `${Math.round(m.minTemp24hF)}° / ${Math.round(m.maxTemp24hF)}°`
                    : "—"}
                </td>
                <td className="py-2 px-2 text-right text-amber-300">
                  {m.maxGust24hMph !== null
                    ? `${Math.round(m.maxGust24hMph)} mph`
                    : "—"}
                </td>
                <td className="py-2 pl-2 text-right text-slate-300">
                  {m.peakCape24hJKg !== null ? `${m.peakCape24hJKg}` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Multi-model overlay chart */}
      <div className="mt-4 h-56 w-full">
        {chartData.length > 0 && (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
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
                tick={{ fill: "#94a3b8", fontSize: 10 }}
                unit={chartVar === "temp" ? "°" : '"'}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
              />
              <Legend wrapperStyle={{ fontSize: "11px" }} />
              {(modelsData?.models ?? [])
                .filter((m) => m.status === "ok")
                .map((m) => (
                  <Line
                    key={m.modelId}
                    type="monotone"
                    dataKey={m.modelId}
                    name={m.label}
                    stroke={MODEL_COLORS[m.modelId] ?? "#94a3b8"}
                    strokeWidth={1.8}
                    dot={false}
                    connectNulls
                  />
                ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}
