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
import { SegmentedControl, useChartTheme } from "@/components/ui/Primitives";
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
  readonly id: ForecastChartMetric;
  readonly label: string;
  readonly icon: typeof Thermometer;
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
  const ct = useChartTheme();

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
    <div className="sanctuary-subcard flex h-full flex-col justify-between gap-4 p-4">
      {selectedDay && (
        <ForecastDaySummary day={selectedDay} dayIndex={selectedDayIndex} />
      )}

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex rounded-full border border-border bg-surface p-0.5 text-xs"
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
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 font-medium transition-colors ${
                metric === id
                  ? "bg-accent-soft text-accent-bright"
                  : "text-muted hover:text-text"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        <SegmentedControl
          value={scope}
          onChange={setScope}
          ariaLabel="Forecast chart timeframe"
          options={[
            { value: "day", label: "Day" },
            { value: "48h", label: "48h" },
            { value: "10d", label: "10-Day" },
          ]}
        />
      </div>

      {/* Recharts Canvas */}
      <div className="h-64 w-full">
        {chartData.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-muted">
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
                  <stop offset="0%" stopColor={ct.amber} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={ct.accent} stopOpacity={0.03} />
                </linearGradient>
                <linearGradient id="fcWindGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={ct.teal} stopOpacity={0.25} />
                  <stop offset="100%" stopColor={ct.teal} stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="fcCloudGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={ct.muted} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={ct.muted} stopOpacity={0.03} />
                </linearGradient>
              </defs>

              <CartesianGrid stroke={ct.grid} strokeDasharray="3 3" />
              <XAxis
                dataKey="tick"
                tick={{ fill: ct.axis, fontSize: 10 }}
                minTickGap={28}
                interval="preserveStartEnd"
              />

              {metric === "temp" && (
                <>
                  <YAxis
                    tick={{ fill: ct.axis, fontSize: 10 }}
                    unit="°"
                    domain={["auto", "auto"]}
                  />
                  {showFreezingLine && (
                    <ReferenceLine
                      y={32}
                      stroke={ct.accent}
                      strokeDasharray="4 4"
                      strokeOpacity={0.55}
                      label={{
                        value: "32°F",
                        position: "insideTopRight",
                        fill: ct.accentBright,
                        fontSize: 10,
                      }}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="tempF"
                    name="Temp (°F)"
                    stroke={ct.amber}
                    strokeWidth={2.2}
                    fill="url(#fcTempGrad)"
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="feelsLikeF"
                    name="Feels Like (°F)"
                    stroke={ct.accent}
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                    dot={false}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="dewpointF"
                    name="Dewpoint (°F)"
                    stroke={ct.sage}
                    strokeWidth={1.4}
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
                    tick={{ fill: ct.axis, fontSize: 10 }}
                    unit="%"
                  />
                  <YAxis
                    yAxisId="amt"
                    orientation="right"
                    tick={{ fill: ct.muted, fontSize: 10 }}
                    unit='"'
                  />
                  <Area
                    yAxisId="pct"
                    type="monotone"
                    dataKey="precipProbPct"
                    name="Precip Chance (%)"
                    stroke={ct.accent}
                    strokeWidth={2}
                    fill={ct.accent}
                    fillOpacity={0.16}
                    connectNulls
                  />
                  <Bar
                    yAxisId="amt"
                    dataKey="precipIn"
                    name="Liquid QPF (in)"
                    fill={ct.accentBright}
                    fillOpacity={0.75}
                    barSize={scope === "day" ? 10 : 6}
                  />
                  {hasSnowInScope && (
                    <Bar
                      yAxisId="amt"
                      dataKey="snowfallIn"
                      name="Snowfall (in)"
                      fill={ct.teal}
                      fillOpacity={0.85}
                      barSize={scope === "day" ? 10 : 6}
                    />
                  )}
                </>
              )}

              {metric === "wind" && (
                <>
                  <YAxis
                    tick={{ fill: ct.axis, fontSize: 10 }}
                    unit=" mph"
                    width={48}
                  />
                  <Area
                    type="monotone"
                    dataKey="windMph"
                    name="Sustained (mph)"
                    stroke={ct.teal}
                    strokeWidth={2}
                    fill="url(#fcWindGrad)"
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="windGustMph"
                    name="Gusts (mph)"
                    stroke={ct.amber}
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
                    tick={{ fill: ct.axis, fontSize: 10 }}
                    unit="%"
                  />
                  <Area
                    type="monotone"
                    dataKey="cloudCoverPct"
                    name="Cloud Cover (%)"
                    stroke={ct.muted}
                    strokeWidth={2}
                    fill="url(#fcCloudGrad)"
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="humidityPct"
                    name="Humidity (%)"
                    stroke={ct.accent}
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
  readonly active?: boolean;
  readonly payload?: readonly { payload: ChartDatum }[];
  readonly metric: ForecastChartMetric;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0].payload;
  const rows: Array<{ label: string; value: string; cls: string }> =
    metric === "temp"
      ? [
          { label: "Temp", value: d.tempF !== null ? `${d.tempF.toFixed(1)}°F` : "—", cls: "text-amber-bright" },
          { label: "Feels Like", value: d.feelsLikeF !== null ? `${d.feelsLikeF.toFixed(1)}°F` : "—", cls: "text-accent-bright" },
          { label: "Dewpoint", value: d.dewpointF !== null ? `${d.dewpointF.toFixed(1)}°F` : "—", cls: "text-sage-bright" },
        ]
      : metric === "precip"
        ? [
            { label: "Chance", value: d.precipProbPct !== null ? `${d.precipProbPct}%` : "—", cls: "text-accent-bright" },
            { label: "Liquid QPF", value: d.precipIn !== null ? `${d.precipIn.toFixed(2)}"` : "—", cls: "text-accent" },
            { label: "Snowfall", value: d.snowfallIn !== null ? `${d.snowfallIn.toFixed(1)}"` : "—", cls: "text-teal-bright" },
          ]
        : metric === "wind"
          ? [
              { label: "Sustained", value: d.windMph !== null ? `${d.windCompass} ${d.windMph.toFixed(0)} mph` : "—", cls: "text-teal-bright" },
              { label: "Gusts", value: d.windGustMph !== null ? `${d.windGustMph.toFixed(0)} mph` : "—", cls: "text-amber-bright" },
            ]
          : [
              { label: "Cloud Cover", value: d.cloudCoverPct !== null ? `${d.cloudCoverPct}%` : "—", cls: "text-text" },
              { label: "Humidity", value: d.humidityPct !== null ? `${d.humidityPct}%` : "—", cls: "text-accent-bright" },
            ];

  return (
    <div className="rounded-xl border border-border-strong bg-surface px-3 py-2 text-xs shadow-lg">
      <div className="flex items-center justify-between gap-4 border-b border-border pb-1">
        <span className="num font-semibold text-text">{d.fullTime}</span>
        <span className="text-[11px] text-muted">{d.condition}</span>
      </div>
      <div className="num mt-1.5 space-y-1 text-[11px]">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-4">
            <span className="text-muted">{r.label}</span>
            <span className={`font-semibold ${r.cls}`}>{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
