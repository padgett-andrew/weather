"use client";

import { useMemo } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertOctagon, Snowflake, Thermometer } from "lucide-react";
import { formatShortHour } from "@/lib/types/dashboard";
import type { WinterRealitySummary } from "@/services/winter-metrics";

interface WinterRealityPanelProps {
  readonly winter: WinterRealitySummary | null;
  readonly sourceModel: string | null;
  readonly loading: boolean;
}

const PTYPE_META: Record<string, { label: string; style: string }> = {
  "all-snow": { label: "All Snow", style: "text-cyan-300" },
  "mixed-rain-snow": { label: "Rain / Snow Line Risk", style: "text-amber-300" },
  "freezing-rain-risk": { label: "Freezing Rain / Warm Nose", style: "text-rose-300" },
  "all-rain": { label: "All Rain", style: "text-sky-300" },
  dry: { label: "Dry", style: "text-slate-300" },
  unknown: { label: "Unavailable", style: "text-slate-400" },
};

export function WinterRealityPanel({
  winter,
  sourceModel,
  loading,
}: WinterRealityPanelProps) {
  const chartData = useMemo(() => {
    if (!winter) return [];
    return winter.hourly
      .filter((_, idx) => idx % 2 === 0)
      .map((h) => ({
        label: formatShortHour(h.validTime),
        temp2mF: h.temp2mF,
        temp850C: h.temp850C,
        freezingLevelFt: h.freezingLevelFt,
      }));
  }, [winter]);

  if (loading && !winter) {
    return (
      <div className="h-80 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
    );
  }

  const pTypeInfo = PTYPE_META[winter?.dominantPType ?? "unknown"] ?? PTYPE_META.unknown;

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Snowflake className="h-4 w-4 text-sky-300" />
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-sky-300">
              Winter Thermal Profile &amp; Rain/Snow Line
            </h2>
            <p className="text-xs text-slate-400">
              Surface °F vs. 850 hPa °C (dashed 0°C freezing line) · {sourceModel ?? "NWP"}
            </p>
          </div>
        </div>
        <span className={`font-mono text-xs font-semibold ${pTypeInfo.style}`}>
          {pTypeInfo.label}
        </span>
      </div>

      {/* Key Thermal Metrics */}
      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <StatBox
          label="Implied SLR"
          value={winter?.estimatedSlr !== null && winter?.estimatedSlr !== undefined ? `${winter.estimatedSlr}:1` : "—"}
          sub={
            winter?.slrSource === "model-ratio"
              ? "From model snow/QPF"
              : winter?.slrSource === "thermal-estimate"
                ? "From 850 hPa profile"
                : "No snow signal"
          }
        />
        <StatBox
          label="850 hPa Range"
          value={
            winter?.minTemp850C !== null &&
            winter?.minTemp850C !== undefined &&
            winter?.maxTemp850C !== null &&
            winter?.maxTemp850C !== undefined
              ? `${winter.minTemp850C}° to ${winter.maxTemp850C}°C`
              : "—"
          }
          sub="≤ -2°C supports snow"
        />
        <StatBox
          label="Min Freezing Lvl"
          value={
            winter?.minFreezingLevelFt !== null &&
            winter?.minFreezingLevelFt !== undefined
              ? `${winter.minFreezingLevelFt.toLocaleString()} ft`
              : "—"
          }
          sub="0 ft = freezing at sfc"
        />
        <StatBox
          label="Refreeze Risk"
          value={
            winter?.refreezeRisk === "high"
              ? "HIGH"
              : winter?.refreezeRisk === "watch"
                ? "WATCH"
                : "Low"
          }
          sub={winter?.rainSnowLineRisk ? "Marginal boundary" : "Stable thermal"}
          accent={
            winter?.refreezeRisk === "high"
              ? "text-rose-400"
              : winter?.refreezeRisk === "watch"
                ? "text-amber-300"
                : "text-emerald-400"
          }
        />
      </div>

      {winter?.refreezeReason && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
          <AlertOctagon className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{winter.refreezeReason}</span>
        </div>
      )}

      {/* Dual-Axis Thermal Profile Chart */}
      <div className="mt-4 h-56 w-full">
        {chartData.length === 0 ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-slate-500">
            <Thermometer className="h-4 w-4" />
            Thermal profile unavailable.
          </div>
        ) : (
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
                yAxisId="sfc"
                tick={{ fill: "#38bdf8", fontSize: 10 }}
                unit="°F"
              />
              <YAxis
                yAxisId="aloft"
                orientation="right"
                tick={{ fill: "#f59e0b", fontSize: 10 }}
                unit="°C"
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
              />
              <ReferenceLine
                yAxisId="sfc"
                y={32}
                stroke="#38bdf8"
                strokeOpacity={0.35}
                strokeDasharray="3 3"
              />
              <ReferenceLine
                yAxisId="aloft"
                y={0}
                stroke="#f59e0b"
                strokeOpacity={0.6}
                strokeDasharray="4 4"
                label={{
                  value: "0°C @ 850hPa",
                  fill: "#f59e0b",
                  fontSize: 10,
                  position: "insideTopRight",
                }}
              />
              <Line
                yAxisId="sfc"
                type="monotone"
                dataKey="temp2mF"
                name="Surface Temp (°F)"
                stroke="#38bdf8"
                strokeWidth={2}
                dot={false}
                connectNulls
              />
              <Line
                yAxisId="aloft"
                type="monotone"
                dataKey="temp850C"
                name="850 hPa Temp (°C)"
                stroke="#f59e0b"
                strokeWidth={2}
                dot={false}
                connectNulls
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}

function StatBox({
  label,
  value,
  sub,
  accent = "text-slate-100",
}: {
  label: string;
  value: string;
  sub: string;
  accent?: string;
}) {
  return (
    <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className={`mt-1 font-mono text-sm font-semibold ${accent}`}>
        {value}
      </div>
      <div className="mt-0.5 truncate text-[10px] text-slate-500">{sub}</div>
    </div>
  );
}
