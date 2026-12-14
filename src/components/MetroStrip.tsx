"use client";

import { Gauge, Wind } from "lucide-react";
import type {
  MetroSpreadSummary,
  StationObservation,
} from "@/services/metro-spread";
import { formatClockTime } from "@/lib/types/dashboard";
import { Badge } from "@/components/ui/Primitives";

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
            className="h-28 animate-pulse rounded-2xl border border-border bg-surface/70"
          />
        ))}
      </div>
    );
  }

  return (
    <section
      aria-label="Local METAR Station Network"
      className="sanctuary-card p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight text-text">
            {locationName} METAR Network
          </h2>
          <p className="text-xs text-muted">
            Live airport surface observations &amp; local microclimate spread
          </p>
        </div>

        {spread && (
          <div className="num flex flex-wrap items-center gap-2 text-xs">
            <Badge tone="accent">
              Metro ΔT {spread.tempSpreadF !== null ? `${spread.tempSpreadF}°F` : "—"}
              {spread.tempMinF !== null && spread.tempMaxF !== null
                ? ` (${spread.tempMinF}–${spread.tempMaxF}°)`
                : ""}
            </Badge>
            {spread.maxGustMph !== null && (
              <Badge tone="amber">Peak gust {spread.maxGustMph} mph</Badge>
            )}
            <Badge tone="neutral">
              {spread.reportingStations}/{spread.totalStations} online
            </Badge>
          </div>
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {observations.map((obs) => {
          const isPrimary = obs.role === "primary";
          return (
            <div
              key={obs.stationId}
              className={`rounded-2xl border p-3.5 transition-colors ${
                isPrimary
                  ? "border-accent/35 bg-accent-soft/45"
                  : "border-border bg-surface-calm"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="num font-mono text-sm font-semibold text-text">
                      {obs.stationId}
                    </span>
                    {isPrimary && <Badge tone="accent">Primary</Badge>}
                    {obs.status === "degraded" && (
                      <Badge tone="amber">Degraded</Badge>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-muted">
                    {obs.stationName}
                  </p>
                </div>

                <div className="num text-right">
                  <div className="font-display text-2xl font-semibold leading-none text-text">
                    {obs.tempF !== null ? `${Math.round(obs.tempF)}°` : "—"}
                  </div>
                  <div className="mt-1 text-[11px] text-muted">
                    DP {obs.dewpointF !== null ? `${Math.round(obs.dewpointF)}°` : "—"}
                  </div>
                </div>
              </div>

              <div className="num mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-[11px] text-text-secondary">
                <span className="inline-flex items-center gap-1">
                  <Wind className="h-3 w-3 text-accent-bright" />
                  {obs.windMph !== null
                    ? `${degToCompass(obs.windDirDeg)} ${Math.round(obs.windMph)}${
                        obs.windGustMph !== null
                          ? `G${Math.round(obs.windGustMph)}`
                          : ""
                      } mph`
                    : "Calm"}
                </span>
                <span className="inline-flex items-center gap-1 text-muted">
                  <Gauge className="h-3 w-3" />
                  {obs.pressureHpa !== null ? `${obs.pressureHpa} hPa` : "—"}
                </span>
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-muted">
                <span className="truncate">{obs.textDescription}</span>
                <span className="num shrink-0">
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
