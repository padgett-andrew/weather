"use client";

import { Cloud, Droplets, Sun, Sunrise, Sunset, Wind } from "lucide-react";
import type { DailyForecastPoint } from "@/providers/open-meteo/forecast";
import {
  degToCompass16,
  formatDayLabel,
  formatLocalTimeHm,
} from "@/services/forecast-utils";
import { describeWmoCode } from "@/services/wmo-codes";
import { WeatherIcon } from "./WeatherIcon";

interface ForecastDaySummaryProps {
  readonly day: DailyForecastPoint;
  readonly dayIndex: number;
}

export function ForecastDaySummary({
  day,
  dayIndex,
}: ForecastDaySummaryProps) {
  const dayMeta = formatDayLabel(day.date, dayIndex);
  const condition = describeWmoCode(day.weatherCode, true);

  return (
    <div className="space-y-3 border-b border-slate-800/80 pb-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-800 bg-slate-900/90">
            <WeatherIcon code={day.weatherCode} className="h-6 w-6" />
          </div>
          <div>
            <div className="text-xs font-medium text-sky-300">
              {dayMeta.fullDate}
            </div>
            <div className="text-base font-semibold text-slate-100">
              {condition.label}
            </div>
          </div>
        </div>

        <div className="text-right font-mono">
          <div className="flex items-baseline justify-end gap-2">
            <span className="text-xl font-semibold text-slate-100">
              {day.tempMaxF !== null ? `${Math.round(day.tempMaxF)}°` : "—"}
            </span>
            <span className="text-sm text-slate-400">
              / {day.tempMinF !== null ? `${Math.round(day.tempMinF)}°F` : "—"}
            </span>
          </div>
          <div className="text-[11px] text-slate-500">
            Feels{" "}
            {day.feelsLikeMaxF !== null && day.feelsLikeMinF !== null
              ? `${Math.round(day.feelsLikeMinF)}°–${Math.round(day.feelsLikeMaxF)}°`
              : "—"}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <DetailStat
          icon={<Droplets className="h-3 w-3 text-sky-400" />}
          label="Precip"
          value={
            day.precipProbMaxPct !== null ? `${day.precipProbMaxPct}%` : "—"
          }
          sub={
            (day.snowfallSumIn ?? 0) >= 0.1
              ? `${day.snowfallSumIn?.toFixed(1)}" snow`
              : day.precipSumIn !== null
                ? `${day.precipSumIn.toFixed(2)}" QPF`
                : "—"
          }
        />
        <DetailStat
          icon={<Wind className="h-3 w-3 text-cyan-400" />}
          label="Wind"
          value={
            day.windMaxMph !== null
              ? `${degToCompass16(day.windDirDominantDeg)} ${Math.round(day.windMaxMph)} mph`
              : "—"
          }
          sub={
            day.windGustMaxMph !== null
              ? `Gusts ${Math.round(day.windGustMaxMph)} mph`
              : "—"
          }
        />
        <DetailStat
          icon={<Cloud className="h-3 w-3 text-slate-300" />}
          label="Sky / UV"
          value={
            day.cloudCoverMeanPct !== null
              ? `${day.cloudCoverMeanPct}% cloud`
              : "—"
          }
          sub={
            day.uvIndexMax !== null
              ? `UV ${day.uvIndexMax.toFixed(1)}`
              : "UV —"
          }
        />
        <DetailStat
          icon={<Sun className="h-3 w-3 text-amber-300" />}
          label="Daylight"
          value={formatLocalTimeHm(day.sunrise)}
          sub={`Set ${formatLocalTimeHm(day.sunset)}`}
          valIcon={<Sunrise className="h-2.5 w-2.5 text-amber-300/80" />}
          subIcon={<Sunset className="h-2.5 w-2.5 text-amber-400/70" />}
        />
      </div>
    </div>
  );
}

function DetailStat({
  icon,
  label,
  value,
  sub,
  valIcon,
  subIcon,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
  valIcon?: React.ReactNode;
  subIcon?: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-slate-800/80 bg-slate-900/70 px-2.5 py-2">
      <div className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-slate-400">
        {icon}
        <span>{label}</span>
      </div>
      <div className="mt-1 flex items-center gap-1 font-mono text-xs font-semibold text-slate-100">
        {valIcon}
        <span className="truncate">{value}</span>
      </div>
      <div className="mt-0.5 flex items-center gap-1 truncate font-mono text-[10px] text-slate-500">
        {subIcon}
        <span className="truncate">{sub}</span>
      </div>
    </div>
  );
}
