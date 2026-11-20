"use client";

import { Compass, Gauge, Wind } from "lucide-react";
import type {
  MetroSpreadSummary,
  StationObservation,
} from "@/services/metro-spread";
import { formatClockTime } from "@/lib/types/dashboard";

interface MetroStripProps {
  readonly locationName?: string;
  readonly observations: readonly StationObservation[];
  readonly spread: MetroSpreadSummary | null;
  readonly loading: boolean;
}

function degToCompass(deg: number | null): string {
  if (deg === null) return "—";
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(deg / 45) % 8];
}

export function MetroStrip({
  locationName = "Twin Cities",
  observations,
  spread,
  loading,
}: MetroStripProps) {
  if (loading && observations.length === 0) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60"
          />
        ))}
      </div>
    );
  }

  return (
    <section aria-label="Local Metro Stations" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <span className="font-medium uppercase tracking-wider text-slate-300">
          {locationName} METAR Network
        </span>
        {spread && (
          <div className="flex flex-wrap items-center gap-3 font-mono">
            <span>
              Metro ΔT:{" "}
              <strong className="text-sky-300">
                {spread.tempSpreadF !== null ? `${spread.tempSpreadF}°F` : "—"}
              </strong>
              {spread.tempMinF !== null && spread.tempMaxF !== null && (
                <span className="text-slate-500">
                  {" "}
                  ({spread.tempMinF}–{spread.tempMaxF}°F)
                </span>
              )}
            </span>
            <span>
              Peak Gust:{" "}
              <strong className="text-amber-300">
                {spread.maxGustMph !== null ? `${spread.maxGustMph} mph` : "—"}
              </strong>
            </span>
            <span className="text-slate-500">
              {spread.reportingStations}/{spread.totalStations} online
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {observations.map((obs) => {
          const isPrimary = obs.role === "primary";
          return (
            <div
              key={obs.stationId}
              className={`rounded-xl border p-3.5 transition-colors ${
                isPrimary
                  ? "border-sky-500/40 bg-slate-900/90"
                  : "border-slate-800 bg-slate-900/60"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-sm font-semibold text-slate-100">
                      {obs.stationId}
                    </span>
                    {isPrimary && (
                      <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium uppercase text-sky-300">
                        Primary
                      </span>
                    )}
                    {obs.status === "degraded" && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium uppercase text-amber-300">
                        Degraded
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">{obs.stationName}</p>
                </div>
                <div className="text-right">
                  <div className="font-mono text-2xl font-semibold leading-none text-slate-100">
                    {obs.tempF !== null ? `${Math.round(obs.tempF)}°` : "—"}
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400">
                    DP {obs.dewpointF !== null ? `${Math.round(obs.dewpointF)}°` : "—"}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-[11px] text-slate-300">
                <span className="inline-flex items-center gap-1 font-mono">
                  <Wind className="h-3 w-3 text-sky-400" />
                  {obs.windMph !== null
                    ? `${degToCompass(obs.windDirDeg)} ${Math.round(obs.windMph)}${
                        obs.windGustMph ? `G${Math.round(obs.windGustMph)}` : ""
                      } mph`
                    : "Calm/—"}
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-slate-400">
                  <Gauge className="h-3 w-3 text-slate-500" />
                  {obs.pressureHpa !== null ? `${obs.pressureHpa} hPa` : "—"}
                </span>
              </div>

              <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                <span className="truncate">
                  {obs.textDescription ?? (obs.status === "degraded" ? "No obs" : "—")}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] text-slate-500">
                  <Compass className="h-2.5 w-2.5" />
                  {formatClockTime(obs.observedAt)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
