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
      <section className="sanctuary-card p-5">
        <div className="h-5 w-44 animate-pulse rounded bg-surface-elevated" />
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-5">
            {Array.from({ length: 7 }).map((_, i) => (
              <div
                key={i}
                className="h-10 animate-pulse rounded-xl bg-surface-elevated/60"
              />
            ))}
          </div>
          <div className="h-80 animate-pulse rounded-2xl bg-surface-elevated/50 lg:col-span-7" />
        </div>
      </section>
    );
  }

  return (
    <section aria-label="10-Day Weather Forecast" className="sanctuary-card p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <CalendarDays className="h-4 w-4 text-accent-bright" />
          <div>
            <h2 className="font-display text-base font-semibold tracking-tight text-text">
              10-Day Outlook &amp; Hourly Detail
            </h2>
            <p className="text-xs text-muted">
              {forecast?.sourceModel ?? "Open-Meteo Best Match"} · Select any day
              to inspect hourly curves
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {bounds.globalMinF !== null && bounds.globalMaxF !== null && (
            <span className="num hidden text-[11px] text-muted sm:inline">
              10d span {Math.round(bounds.globalMinF)}°–
              {Math.round(bounds.globalMaxF)}°F
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowGraphs((prev) => !prev)}
            aria-pressed={showGraphs}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
              showGraphs
                ? "border-accent/35 bg-accent-soft text-accent-bright"
                : "border-border-strong bg-surface-elevated text-text-secondary hover:bg-surface-hover hover:text-text"
            }`}
          >
            <ChartSpline className="h-3.5 w-3.5" />
            {showGraphs ? "Hide Graphs" : "Show Graphs"}
          </button>
        </div>
      </div>

      {daily.length === 0 ? (
        <div className="sanctuary-subcard mt-4 p-6 text-center text-xs text-muted">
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
                  className={`group flex w-full cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all ${
                    isSelected && showGraphs
                      ? "border-accent/40 bg-accent-soft/65 shadow-xs"
                      : "border-transparent bg-surface-calm/60 hover:border-border hover:bg-surface-elevated/70"
                  }`}
                >
                  <div className="w-14 shrink-0">
                    <div
                      className={`text-xs font-semibold ${
                        idx === 0 ? "text-accent-bright" : "text-text"
                      }`}
                    >
                      {weekday}
                    </div>
                    <div className="num text-[10px] text-muted">{monthDay}</div>
                  </div>

                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <WeatherIcon code={day.weatherCode} className="h-4 w-4" />
                    <div className="min-w-0">
                      <div className="truncate text-xs text-text-secondary">
                        {cond.shortLabel}
                      </div>
                      {showPrecipBadge && (
                        <div className="num flex items-center gap-1 text-[10px]">
                          <Droplets className="h-2.5 w-2.5 text-accent-bright" />
                          <span
                            className={
                              hasSnow ? "text-teal-bright" : "text-accent-bright"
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

                  {!showGraphs && (
                    <div className="num hidden items-center gap-4 text-[11px] text-muted md:flex">
                      <span className="inline-flex w-28 items-center gap-1">
                        <Wind className="h-3 w-3 text-teal-bright" />
                        {day.windMaxMph !== null
                          ? `${degToCompass16(day.windDirDominantDeg)} ${Math.round(day.windMaxMph)}${
                              day.windGustMaxMph !== null
                                ? `G${Math.round(day.windGustMaxMph)}`
                                : ""
                            }`
                          : "—"}
                      </span>
                      <span className="inline-flex w-16 items-center gap-1">
                        <Cloud className="h-3 w-3" />
                        {day.cloudCoverMeanPct !== null
                          ? `${day.cloudCoverMeanPct}%`
                          : "—"}
                      </span>
                    </div>
                  )}

                  <div className="num flex w-36 shrink-0 items-center gap-2 sm:w-44">
                    <span className="w-8 text-right text-xs text-muted">
                      {day.tempMinF !== null
                        ? `${Math.round(day.tempMinF)}°`
                        : "—"}
                    </span>
                    <div className="relative h-1.5 flex-1 overflow-visible rounded-full bg-surface-elevated">
                      {bar && (
                        <div
                          className="absolute bottom-0 top-0 rounded-full"
                          style={{
                            left: `${bar.leftPct}%`,
                            width: `${bar.widthPct}%`,
                            background: bar.gradientCss,
                          }}
                        />
                      )}
                      {idx === 0 && currentDotPct !== null && (
                        <span
                          title={`Current: ${Math.round(currentTempF ?? 0)}°F`}
                          className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-text shadow-xs"
                          style={{ left: `${currentDotPct}%` }}
                        />
                      )}
                    </div>
                    <span className="w-8 text-xs font-semibold text-text">
                      {day.tempMaxF !== null
                        ? `${Math.round(day.tempMaxF)}°`
                        : "—"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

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
