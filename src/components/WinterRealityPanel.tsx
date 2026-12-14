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
import {
  Badge,
  InfoHint,
  useChartTheme,
  type SemanticTone,
} from "@/components/ui/Primitives";

interface WinterRealityPanelProps {
  readonly winter: WinterRealitySummary | null;
  readonly sourceModel: string | null;
  readonly loading: boolean;
  readonly onExplain?: () => void;
}

const PTYPE_META: Record<string, { label: string; tone: SemanticTone }> = {
  "all-snow": { label: "All Snow", tone: "teal" },
  "mixed-rain-snow": { label: "Rain / Snow Line Risk", tone: "amber" },
  "freezing-rain-risk": { label: "Freezing Rain / Warm Nose", tone: "rose" },
  "all-rain": { label: "All Rain", tone: "accent" },
  dry: { label: "Dry", tone: "neutral" },
  unknown: { label: "Unavailable", tone: "neutral" },
};

export function WinterRealityPanel({
  winter,
  sourceModel,
  loading,
  onExplain,
}: WinterRealityPanelProps) {
  const ct = useChartTheme();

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
      <div className="h-80 animate-pulse rounded-2xl border border-border bg-surface/70" />
    );
  }

  const pTypeInfo =
    PTYPE_META[winter?.dominantPType ?? "unknown"] ?? PTYPE_META.unknown;

  return (
    <section className="sanctuary-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <Snowflake className="h-4 w-4 text-accent-bright" />
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="font-display text-base font-semibold tracking-tight text-text">
                Vertical Thermal Profile &amp; Rain/Snow Line
              </h2>
              {onExplain && (
                <InfoHint
                  label="Explain 850 hPa thermal profile, warm nose, and SLR"
                  onClick={onExplain}
                />
              )}
            </div>
            <p className="text-xs text-muted">
              Surface °F vs. 850 hPa °C (dashed 0°C freezing line) ·{" "}
              {sourceModel ?? "NWP"}
            </p>
          </div>
        </div>
        <Badge tone={pTypeInfo.tone}>{pTypeInfo.label}</Badge>
      </div>

      {/* Key Thermal Metrics */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <StatBox
          label="Implied SLR"
          value={
            winter?.estimatedSlr !== null && winter?.estimatedSlr !== undefined
              ? `${winter.estimatedSlr}:1`
              : "—"
          }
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
          sub={
            winter?.rainSnowLineRisk ? "Marginal boundary" : "Stable thermal"
          }
          accent={
            winter?.refreezeRisk === "high"
              ? "text-rose-bright"
              : winter?.refreezeRisk === "watch"
                ? "text-amber-bright"
                : "text-sage-bright"
          }
        />
      </div>

      {winter?.refreezeReason && (
        <div className="mt-3 flex items-center gap-2 rounded-2xl border border-rose/35 bg-rose-soft px-3.5 py-2.5 text-xs text-rose-bright">
          <AlertOctagon className="h-4 w-4 shrink-0" />
          <span>{winter.refreezeReason}</span>
        </div>
      )}

      {/* Dual-Axis Thermal Profile Chart */}
      <div className="mt-4 h-56 w-full">
        {chartData.length === 0 ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-muted">
            <Thermometer className="h-4 w-4" />
            Thermal profile unavailable.
          </div>
        ) : (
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
                yAxisId="sfc"
                tick={{ fill: ct.accentBright, fontSize: 10 }}
                unit="°F"
              />
              <YAxis
                yAxisId="aloft"
                orientation="right"
                tick={{ fill: ct.amber, fontSize: 10 }}
                unit="°C"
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
              <ReferenceLine
                yAxisId="sfc"
                y={32}
                stroke={ct.accent}
                strokeOpacity={0.4}
                strokeDasharray="3 3"
              />
              <ReferenceLine
                yAxisId="aloft"
                y={0}
                stroke={ct.amber}
                strokeOpacity={0.65}
                strokeDasharray="4 4"
                label={{
                  value: "0°C @ 850hPa",
                  fill: ct.amber,
                  fontSize: 10,
                  position: "insideTopRight",
                }}
              />
              <Line
                yAxisId="sfc"
                type="monotone"
                dataKey="temp2mF"
                name="Surface Temp (°F)"
                stroke={ct.accent}
                strokeWidth={2}
                dot={false}
                connectNulls
              />
              <Line
                yAxisId="aloft"
                type="monotone"
                dataKey="temp850C"
                name="850 hPa Temp (°C)"
                stroke={ct.amber}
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
  accent = "text-text",
}: {
  readonly label: string;
  readonly value: string;
  readonly sub: string;
  readonly accent?: string;
}) {
  return (
    <div className="sanctuary-subcard px-3 py-2.5">
      <div className="text-[11px] text-muted">{label}</div>
      <div className={`num mt-1 text-sm font-semibold ${accent}`}>{value}</div>
      <div className="num mt-0.5 truncate text-[10px] text-muted">{sub}</div>
    </div>
  );
}
