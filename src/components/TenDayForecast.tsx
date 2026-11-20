"use client";

import { useMemo, useState } from "react";
import { CalendarDays, ChartSpline, Cloud, Droplets, Wind } from "lucide-react";
import type { ForecastApiResponse } from "@/lib/types/dashboard";
import {
  computeCurrentTempDotPct,
  computeThermalBarGeometry,
  computeThermalBounds,
  degToCompass16,
  formatDayLabel,
} from "@/services/forecast-utils";
import { describeWmoCode } from "@/services/wmo-codes";
import { ForecastGraphs } from "./ForecastGraphs";
import { WeatherIcon } from "./WeatherIcon";

interface TenDayForecastProps {
  readonly forecast: ForecastApiResponse | null;
  readonly currentTempF: number | null;
  readonly loading: boolean;
}

export function TenDayForecast({
  forecast,
  currentTempF,
  loading,
}: TenDayForecastProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [showGraphs, setShowGraphs] = useState(true);

  const daily = forecast?.daily ?? [];
  const hourly = forecast?.hourly ?? [];

  const bounds = useMemo(() => computeThermalBounds(daily), [daily]);
  const currentDotPct = useMemo(
    () => computeCurrentTempDotPct(currentTempF, bounds),
    [currentTempF, bounds]
  );

  const safeIndex =
    daily.length > 0 ? Math.min(selectedIndex, daily.length - 1) : 0;
  const selectedDay = daily[safeIndex] ?? null;

  if (loading && !forecast) {
    return (
      <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="h-5 w-44 animate-pulse rounded bg-slate-800" />
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-5">
            {Array.from({ length: 7 }).map((_, i) => (
              <div
                key={i}
                className="h-10 animate-pulse rounded-lg bg-slate-800/60"
              />
            ))}
          </div>
          <div className="h-80 animate-pulse rounded-xl bg-slate-800/50 lg:col-span-7" />
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="10-Day Weather Forecast"
      className="rounded-xl border border-slate-800 bg-slate-900/75 p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <CalendarDays className="h-4 w-4 text-amber-300" />
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
              10-Day Forecast
            </h2>
            <p className="text-xs text-slate-400">
              {forecast?.sourceModel ?? "Open-Meteo Best Match"} · Daily sky,
              thermal range &amp; hourly detail
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {bounds.globalMinF !== null && bounds.globalMaxF !== null && (
            <span className="hidden font-mono text-[11px] text-slate-500 sm:inline">
              10d span {Math.round(bounds.globalMinF)}°–
              {Math.round(bounds.globalMaxF)}°F
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowGraphs((prev) => !prev)}
            aria-pressed={showGraphs}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              showGraphs
                ? "border-sky-500/40 bg-sky-500/15 text-sky-300 hover:bg-sky-500/20"
                : "border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700"
            }`}
          >
            <ChartSpline className="h-3.5 w-3.5" />
            {showGraphs ? "Hide Graphs" : "Show Graphs"}
          </button>
        </div>
      </div>

      {daily.length === 0 ? (
        <div className="mt-4 rounded-lg border border-slate-800/80 bg-slate-950/50 p-6 text-center text-xs text-slate-400">
          10-day forecast data is temporarily unavailable.
        </div>
      ) : (
        <div
          className={`mt-4 grid grid-cols-1 gap-4 ${
            showGraphs ? "lg:grid-cols-12" : ""
          }`}
        >
          {/* 10-Day Daily List */}
          <div
            className={`space-y-1 ${showGraphs ? "lg:col-span-5" : ""}`}
            role="listbox"
            aria-label="Daily forecast rows"
          >
            {daily.map((day, idx) => {
              const isSelected = idx === safeIndex;
              const { weekday, monthDay } = formatDayLabel(day.date, idx);
              const cond = describeWmoCode(day.weatherCode, true);
              const bar = computeThermalBarGeometry(
                day.tempMinF,
                day.tempMaxF,
                bounds
              );
              const showPrecipBadge =
                day.precipProbMaxPct !== null && day.precipProbMaxPct >= 15;
              const hasSnow = (day.snowfallSumIn ?? 0) >= 0.1;

              return (
                <button
                  key={day.date}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => setSelectedIndex(idx)}
                  className={`group flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-all ${
                    isSelected && showGraphs
                      ? "border-sky-500/45 bg-sky-500/10 shadow-sm"
                      : "border-transparent bg-slate-950/40 hover:border-slate-800 hover:bg-slate-800/50"
                  }`}
                >
                  {/* Day + Date */}
                  <div className="w-14 shrink-0">
                    <div
                      className={`text-xs font-semibold ${
                        idx === 0 ? "text-sky-300" : "text-slate-100"
                      }`}
                    >
                      {weekday}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {monthDay}
                    </div>
                  </div>

                  {/* Icon + Sky Condition */}
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <WeatherIcon code={day.weatherCode} className="h-4 w-4" />
                    <div className="min-w-0">
                      <div className="truncate text-xs text-slate-200">
                        {cond.shortLabel}
                      </div>
                      {showPrecipBadge && (
                        <div className="flex items-center gap-1 font-mono text-[10px]">
                          <Droplets className="h-2.5 w-2.5 text-sky-400" />
                          <span
                            className={
                              hasSnow ? "text-cyan-300" : "text-sky-300"
                            }
                          >
                            {day.precipProbMaxPct}%
                            {hasSnow && day.snowfallSumIn !== null
                              ? ` · ${day.snowfallSumIn.toFixed(1)}"`
                              : (day.precipSumIn ?? 0) >= 0.05 &&
                                  day.precipSumIn !== null
                                ? ` · ${day.precipSumIn.toFixed(2)}"`
                                : ""}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Extra precision columns when graphs are collapsed */}
                  {!showGraphs && (
                    <div className="hidden items-center gap-4 font-mono text-[11px] text-slate-400 md:flex">
                      <span className="inline-flex w-28 items-center gap-1">
                        <Wind className="h-3 w-3 text-cyan-400/80" />
                        {day.windMaxMph !== null
                          ? `${degToCompass16(day.windDirDominantDeg)} ${Math.round(day.windMaxMph)}${
                              day.windGustMaxMph !== null
                                ? `G${Math.round(day.windGustMaxMph)}`
                                : ""
                            }`
                          : "—"}
                      </span>
                      <span className="inline-flex w-16 items-center gap-1 text-slate-500">
                        <Cloud className="h-3 w-3 text-slate-400" />
                        {day.cloudCoverMeanPct !== null
                          ? `${day.cloudCoverMeanPct}%`
                          : "—"}
                      </span>
                    </div>
                  )}

                  {/* Normalized Thermal Range Bar */}
                  <div className="flex w-36 shrink-0 items-center gap-2 sm:w-44">
                    <span className="w-8 text-right font-mono text-xs text-slate-400">
                      {day.tempMinF !== null
                        ? `${Math.round(day.tempMinF)}°`
                        : "—"}
                    </span>
                    <div className="relative h-1.5 flex-1 overflow-visible rounded-full bg-slate-800/90">
                      {bar && (
                        <div
                          className="absolute top-0 bottom-0 rounded-full"
                          style={{
                            left: `${bar.leftPct}%`,
                            width: `${bar.widthPct}%`,
                            background: bar.gradientCss,
                          }}
                        />
                      )}
                      {idx === 0 && currentDotPct !== null && (
                        <span
                          title={`Current KMSP: ${Math.round(currentTempF ?? 0)}°F`}
                          className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-950 bg-white shadow-[0_0_6px_rgba(255,255,255,0.85)]"
                          style={{ left: `${currentDotPct}%` }}
                        />
                      )}
                    </div>
                    <span className="w-8 font-mono text-xs font-semibold text-slate-100">
                      {day.tempMaxF !== null
                        ? `${Math.round(day.tempMaxF)}°`
                        : "—"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Optional Precision Graphs & Selected Day Detail */}
          {showGraphs && (
            <div className="lg:col-span-7">
              <ForecastGraphs
                selectedDay={selectedDay}
                selectedDayIndex={safeIndex}
                hourly={hourly}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
