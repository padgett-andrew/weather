"use client";

import { useMemo, useState } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Cloud, CloudRain, Thermometer, Wind } from "lucide-react";
import type {
  DailyForecastPoint,
  HourlyForecastPoint,
} from "@/providers/open-meteo/forecast";
import { degToCompass16, formatHourTick } from "@/services/forecast-utils";
import { describeWmoCode } from "@/services/wmo-codes";
import { ForecastDaySummary } from "./ForecastDaySummary";

export type ForecastChartMetric = "temp" | "precip" | "wind" | "clouds";
type ForecastChartScope = "day" | "48h" | "10d";

interface ForecastGraphsProps {
  readonly selectedDay: DailyForecastPoint | null;
  readonly selectedDayIndex: number;
  readonly hourly: readonly HourlyForecastPoint[];
}

interface ChartDatum {
  readonly tick: string;
  readonly fullTime: string;
  readonly condition: string;
  readonly tempF: number | null;
  readonly feelsLikeF: number | null;
  readonly dewpointF: number | null;
  readonly precipProbPct: number | null;
  readonly precipIn: number | null;
  readonly snowfallIn: number | null;
  readonly windMph: number | null;
  readonly windGustMph: number | null;
  readonly windCompass: string;
  readonly cloudCoverPct: number | null;
  readonly humidityPct: number | null;
}

const METRIC_TABS: readonly {
  id: ForecastChartMetric;
  label: string;
  icon: typeof Thermometer;
}[] = [
  { id: "temp", label: "Temp", icon: Thermometer },
  { id: "precip", label: "Precip", icon: CloudRain },
  { id: "wind", label: "Wind", icon: Wind },
  { id: "clouds", label: "Clouds", icon: Cloud },
];

export function ForecastGraphs({
  selectedDay,
  selectedDayIndex,
  hourly,
}: ForecastGraphsProps) {
  const [metric, setMetric] = useState<ForecastChartMetric>("temp");
  const [scope, setScope] = useState<ForecastChartScope>("day");

  const chartData = useMemo<ChartDatum[]>(() => {
    if (hourly.length === 0) return [];

    let slice: readonly HourlyForecastPoint[];
    if (scope === "day" && selectedDay) {
      slice = hourly.filter((pt) => pt.date === selectedDay.date);
    } else if (scope === "48h") {
      slice = hourly.slice(0, 48);
    } else {
      slice = hourly.filter((_, idx) => idx % 3 === 0);
    }

    const includeDate = scope !== "day";
    return slice.map((pt) => ({
      tick: formatHourTick(pt.validTime, includeDate),
      fullTime: formatHourTick(pt.validTime, true),
      condition: describeWmoCode(pt.weatherCode, pt.isDay).shortLabel,
      tempF: pt.tempF,
      feelsLikeF: pt.feelsLikeF,
      dewpointF: pt.dewpointF,
      precipProbPct: pt.precipProbPct,
      precipIn: pt.precipIn,
      snowfallIn: pt.snowfallIn,
      windMph: pt.windMph,
      windGustMph: pt.windGustMph,
      windCompass: degToCompass16(pt.windDirDeg),
      cloudCoverPct: pt.cloudCoverPct,
      humidityPct: pt.humidityPct,
    }));
  }, [hourly, scope, selectedDay]);

  const showFreezingLine = useMemo(() => {
    if (metric !== "temp") return false;
    const temps = chartData
      .map((d) => d.tempF)
      .filter((v): v is number => v !== null);
    if (temps.length === 0) return false;
    return Math.min(...temps) <= 38 && Math.max(...temps) >= 26;
  }, [chartData, metric]);

  const hasSnowInScope = useMemo(
    () => chartData.some((d) => (d.snowfallIn ?? 0) > 0),
    [chartData]
  );

  return (
    <div className="flex h-full flex-col justify-between gap-4 rounded-xl border border-slate-800/90 bg-slate-950/55 p-4">
      {selectedDay && (
        <ForecastDaySummary day={selectedDay} dayIndex={selectedDayIndex} />
      )}

      {/* Graph Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex rounded-lg border border-slate-800 bg-slate-900/90 p-0.5 text-xs"
          role="tablist"
          aria-label="Forecast graph metric"
        >
          {METRIC_TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={metric === id}
              onClick={() => setMetric(id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors ${
                metric === id
                  ? "bg-sky-500/20 text-sky-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="flex rounded-lg border border-slate-800 bg-slate-900/90 p-0.5 font-mono text-[11px]">
          {(
            [
              { id: "day", label: "Day" },
              { id: "48h", label: "48h" },
              { id: "10d", label: "10-Day" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setScope(item.id)}
              className={`rounded-md px-2 py-1 transition-colors ${
                scope === item.id
                  ? "bg-slate-700/80 text-slate-100"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Recharts Canvas */}
      <div className="h-64 w-full">
        {chartData.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-slate-500">
            Hourly forecast graph data unavailable.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartData}
              margin={{ top: 8, right: 10, left: -14, bottom: 0 }}
            >
              <defs>
                <linearGradient id="fcTempGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.32} />
                  <stop offset="100%" stopColor="#38bdf8" stopOpacity={0.03} />
                </linearGradient>
                <linearGradient id="fcWindGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#22d3ee" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="#22d3ee" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="fcCloudGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#94a3b8" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#94a3b8" stopOpacity={0.04} />
                </linearGradient>
              </defs>

              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
              <XAxis
                dataKey="tick"
                tick={{ fill: "#94a3b8", fontSize: 10 }}
                minTickGap={28}
                interval="preserveStartEnd"
              />

              {metric === "temp" && (
                <>
                  <YAxis
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                    unit="°"
                    domain={["auto", "auto"]}
                  />
                  {showFreezingLine && (
                    <ReferenceLine
                      y={32}
                      stroke="#38bdf8"
                      strokeDasharray="4 4"
                      strokeOpacity={0.55}
                      label={{
                        value: "32°F",
                        position: "insideTopRight",
                        fill: "#38bdf8",
                        fontSize: 10,
                      }}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="tempF"
                    name="Temp (°F)"
                    stroke="#f59e0b"
                    strokeWidth={2.2}
                    fill="url(#fcTempGrad)"
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="feelsLikeF"
                    name="Feels Like (°F)"
                    stroke="#38bdf8"
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="dewpointF"
                    name="Dewpoint (°F)"
                    stroke="#10b981"
                    strokeWidth={1.3}
                    strokeDasharray="2 3"
                    dot={false}
                    connectNulls
                  />
                </>
              )}

              {metric === "precip" && (
                <>
                  <YAxis
                    yAxisId="pct"
                    domain={[0, 100]}
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                    unit="%"
                  />
                  <YAxis
                    yAxisId="amt"
                    orientation="right"
                    tick={{ fill: "#64748b", fontSize: 10 }}
                    unit='"'
                  />
                  <Area
                    yAxisId="pct"
                    type="monotone"
                    dataKey="precipProbPct"
                    name="Precip Chance (%)"
                    stroke="#38bdf8"
                    strokeWidth={2}
                    fill="#38bdf8"
                    fillOpacity={0.16}
                    connectNulls
                  />
                  <Bar
                    yAxisId="amt"
                    dataKey="precipIn"
                    name="Liquid QPF (in)"
                    fill="#0ea5e9"
                    fillOpacity={0.75}
                    barSize={scope === "day" ? 10 : 6}
                  />
                  {hasSnowInScope && (
                    <Bar
                      yAxisId="amt"
                      dataKey="snowfallIn"
                      name="Snowfall (in)"
                      fill="#67e8f9"
                      fillOpacity={0.85}
                      barSize={scope === "day" ? 10 : 6}
                    />
                  )}
                </>
              )}

              {metric === "wind" && (
                <>
                  <YAxis
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                    unit=" mph"
                    width={48}
                  />
                  <Area
                    type="monotone"
                    dataKey="windMph"
                    name="Sustained (mph)"
                    stroke="#22d3ee"
                    strokeWidth={2}
                    fill="url(#fcWindGrad)"
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="windGustMph"
                    name="Gusts (mph)"
                    stroke="#f59e0b"
                    strokeWidth={1.7}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />
                </>
              )}

              {metric === "clouds" && (
                <>
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                    unit="%"
                  />
                  <Area
                    type="monotone"
                    dataKey="cloudCoverPct"
                    name="Cloud Cover (%)"
                    stroke="#94a3b8"
                    strokeWidth={2}
                    fill="url(#fcCloudGrad)"
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="humidityPct"
                    name="Humidity (%)"
                    stroke="#38bdf8"
                    strokeWidth={1.7}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />
                </>
              )}

              <Tooltip content={<ForecastTooltip metric={metric} />} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

function ForecastTooltip({
  active,
  payload,
  metric,
}: {
  active?: boolean;
  payload?: readonly { payload: ChartDatum }[];
  metric: ForecastChartMetric;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0].payload;

  return (
    <div className="rounded-lg border border-slate-700 bg-slate-950/95 px-3 py-2 text-xs shadow-xl">
      <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-1">
        <span className="font-mono font-semibold text-slate-200">
          {d.fullTime}
        </span>
        <span className="text-[11px] text-slate-400">{d.condition}</span>
      </div>
      <div className="mt-1.5 space-y-1 font-mono text-[11px]">
        {metric === "temp" && (
          <>
            <TooltipRow label="Temp" value={d.tempF !== null ? `${d.tempF.toFixed(1)}°F` : "—"} color="text-amber-300" />
            <TooltipRow label="Feels Like" value={d.feelsLikeF !== null ? `${d.feelsLikeF.toFixed(1)}°F` : "—"} color="text-sky-300" />
            <TooltipRow label="Dewpoint" value={d.dewpointF !== null ? `${d.dewpointF.toFixed(1)}°F` : "—"} color="text-emerald-300" />
          </>
        )}
        {metric === "precip" && (
          <>
            <TooltipRow label="Chance" value={d.precipProbPct !== null ? `${d.precipProbPct}%` : "—"} color="text-sky-300" />
            <TooltipRow label="Liquid QPF" value={d.precipIn !== null ? `${d.precipIn.toFixed(2)}"` : "—"} color="text-sky-400" />
            <TooltipRow label="Snowfall" value={d.snowfallIn !== null ? `${d.snowfallIn.toFixed(1)}"` : "—"} color="text-cyan-300" />
          </>
        )}
        {metric === "wind" && (
          <>
            <TooltipRow label="Sustained" value={d.windMph !== null ? `${d.windCompass} ${d.windMph.toFixed(0)} mph` : "—"} color="text-cyan-300" />
            <TooltipRow label="Gusts" value={d.windGustMph !== null ? `${d.windGustMph.toFixed(0)} mph` : "—"} color="text-amber-300" />
          </>
        )}
        {metric === "clouds" && (
          <>
            <TooltipRow label="Cloud Cover" value={d.cloudCoverPct !== null ? `${d.cloudCoverPct}%` : "—"} color="text-slate-200" />
            <TooltipRow label="Humidity" value={d.humidityPct !== null ? `${d.humidityPct}%` : "—"} color="text-sky-300" />
          </>
        )}
      </div>
    </div>
  );
}

function TooltipRow({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-slate-400">{label}</span>
      <span className={`font-semibold ${color}`}>{value}</span>
    </div>
  );
}
