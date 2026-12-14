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
import {
  Badge,
  InfoHint,
  SegmentedControl,
  useChartTheme,
} from "@/components/ui/Primitives";

interface ModelComparisonProps {
  readonly modelsData: ModelsApiResponse | null;
  readonly loading: boolean;
  readonly onExplain?: () => void;
}

export function ModelComparison({
  modelsData,
  loading,
  onExplain,
}: ModelComparisonProps) {
  const [chartVar, setChartVar] = useState<"temp" | "precip">("temp");
  const ct = useChartTheme();

  const modelColors: Record<string, string> = {
    ncep_nbm_conus: ct.accent,
    ncep_hrrr_conus: ct.rose,
    gfs_seamless: ct.sage,
    ecmwf_ifs025: ct.amber,
    icon_seamless: ct.violet,
  };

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
      <div className="h-80 animate-pulse rounded-2xl border border-border bg-surface/70" />
    );
  }

  return (
    <section className="sanctuary-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <GitCompare className="h-4 w-4 text-violet-bright" />
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="font-display text-base font-semibold tracking-tight text-text">
                Multi-Model Guidance Comparison
              </h2>
              {onExplain && (
                <InfoHint
                  label="How NBM, HRRR, GFS, ECMWF, and ICON differ"
                  onClick={onExplain}
                />
              )}
            </div>
            <p className="text-xs text-muted">
              NOAA NBM · HRRR · GFS · ECMWF IFS · ICON side-by-side
            </p>
          </div>
        </div>

        <SegmentedControl
          value={chartVar}
          onChange={setChartVar}
          ariaLabel="Model comparison metric"
          options={[
            { value: "temp", label: "Temp (°F)" },
            { value: "precip", label: "Hourly QPF (in)" },
          ]}
        />
      </div>

      {/* Comparison Table */}
      <div className="mt-4 overflow-x-auto">
        <table className="num w-full text-left text-xs">
          <thead>
            <tr className="border-b border-border text-[11px] uppercase tracking-wide text-muted">
              <th className="pb-2 pr-3 font-medium">Model</th>
              <th className="px-2 pb-2 text-right font-medium">24h QPF</th>
              <th className="px-2 pb-2 text-right font-medium">48h QPF</th>
              <th className="px-2 pb-2 text-right font-medium">24h Snow</th>
              <th className="px-2 pb-2 text-right font-medium">48h Snow</th>
              <th className="px-2 pb-2 text-right font-medium">24h Min/Max</th>
              <th className="px-2 pb-2 text-right font-medium">Max Gust</th>
              <th className="pb-2 pl-2 text-right font-medium">Peak CAPE</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {(modelsData?.models ?? []).map((m) => (
              <tr
                key={m.modelId}
                className="transition-colors hover:bg-surface-calm/70"
              >
                <td className="py-2.5 pr-3 font-medium text-text">
                  <span className="inline-flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: modelColors[m.modelId] ?? ct.muted,
                      }}
                    />
                    {m.label}
                    {m.status === "degraded" && (
                      <Badge tone="amber" className="px-1.5 py-0 text-[10px]">
                        off
                      </Badge>
                    )}
                  </span>
                </td>
                <td className="px-2 py-2.5 text-right text-text">
                  {m.qpf24hIn !== null ? `${m.qpf24hIn.toFixed(2)}"` : "—"}
                </td>
                <td className="px-2 py-2.5 text-right text-text-secondary">
                  {m.qpf48hIn !== null ? `${m.qpf48hIn.toFixed(2)}"` : "—"}
                </td>
                <td className="px-2 py-2.5 text-right text-teal-bright">
                  {m.snow24hIn !== null ? `${m.snow24hIn.toFixed(1)}"` : "—"}
                </td>
                <td className="px-2 py-2.5 text-right text-teal">
                  {m.snow48hIn !== null ? `${m.snow48hIn.toFixed(1)}"` : "—"}
                </td>
                <td className="px-2 py-2.5 text-right text-text-secondary">
                  {m.minTemp24hF !== null && m.maxTemp24hF !== null
                    ? `${Math.round(m.minTemp24hF)}° / ${Math.round(m.maxTemp24hF)}°`
                    : "—"}
                </td>
                <td className="px-2 py-2.5 text-right text-amber-bright">
                  {m.maxGust24hMph !== null
                    ? `${Math.round(m.maxGust24hMph)} mph`
                    : "—"}
                </td>
                <td className="py-2.5 pl-2 text-right text-text-secondary">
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
              <CartesianGrid stroke={ct.grid} strokeDasharray="3 3" />
              <XAxis
                dataKey="label"
                tick={{ fill: ct.axis, fontSize: 10 }}
                minTickGap={36}
                interval="preserveStartEnd"
              />
              <YAxis
                tick={{ fill: ct.axis, fontSize: 10 }}
                unit={chartVar === "temp" ? "°" : '"'}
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
              <Legend wrapperStyle={{ fontSize: "11px" }} />
              {(modelsData?.models ?? [])
                .filter((m) => m.status === "ok")
                .map((m) => (
                  <Line
                    key={m.modelId}
                    type="monotone"
                    dataKey={m.modelId}
                    name={m.label}
                    stroke={modelColors[m.modelId] ?? ct.muted}
                    strokeWidth={1.9}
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
