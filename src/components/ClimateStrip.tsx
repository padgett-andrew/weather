"use client";

import { useMemo } from "react";
import { Flame, History, Snowflake } from "lucide-react";
import type {
  ClimateApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";
import { compareWithClimatology } from "@/services/climate-context";

interface ClimateStripProps {
  readonly climateData: ClimateApiResponse | null;
  readonly observations: ObservationsApiResponse | null;
  readonly models: ModelsApiResponse | null;
}

export function ClimateStrip({
  climateData,
  observations,
  models,
}: ClimateStripProps) {
  const comparison = useMemo(() => {
    const climate = climateData?.climate;
    if (!climate) return null;

    // Combine current KMSP observed temp with NBM / model 24h max & min
    const kmspTemp =
      observations?.observations.find((o) => o.stationId === "KMSP")?.tempF ??
      null;
    const nbm =
      models?.models.find((m) => m.modelId === "ncep_nbm_conus" && m.status === "ok") ??
      models?.models.find((m) => m.status === "ok");

    const highCandidates = [kmspTemp, nbm?.maxTemp24hF ?? null].filter(
      (v): v is number => v !== null
    );
    const lowCandidates = [kmspTemp, nbm?.minTemp24hF ?? null].filter(
      (v): v is number => v !== null
    );

    const peakTempF =
      highCandidates.length > 0 ? Math.max(...highCandidates) : null;
    const troughTempF =
      lowCandidates.length > 0 ? Math.min(...lowCandidates) : null;

    return compareWithClimatology(climate, peakTempF, troughTempF);
  }, [climateData, observations, models]);

  const climate = climateData?.climate;
  if (!climate) return null;

  const isRecordHighAlert =
    comparison && comparison.recordHighStatus !== "none";
  const isRecordLowAlert =
    comparison && comparison.recordLowStatus !== "none";

  return (
    <section
      aria-label="Daily Climatology and Records"
      className={`rounded-xl border px-4 py-3 ${
        isRecordHighAlert
          ? "border-amber-500/50 bg-amber-950/25"
          : isRecordLowAlert
            ? "border-cyan-500/50 bg-cyan-950/25"
            : "border-slate-800 bg-slate-900/60"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {isRecordHighAlert ? (
            <Flame className="h-4 w-4 shrink-0 text-amber-400" />
          ) : isRecordLowAlert ? (
            <Snowflake className="h-4 w-4 shrink-0 text-cyan-400" />
          ) : (
            <History className="h-4 w-4 shrink-0 text-slate-400" />
          )}

          <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            {climate.dateLabel} Climatology ({climate.stationId})
          </span>

          {comparison?.headline && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                isRecordHighAlert
                  ? "bg-amber-500/20 text-amber-200"
                  : "bg-cyan-500/20 text-cyan-200"
              }`}
            >
              {comparison.headline}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-slate-300">
          <span>
            Normal:{" "}
            <strong className="text-slate-100">
              {climate.normalHighF !== null ? `${Math.round(climate.normalHighF)}°` : "—"} /{" "}
              {climate.normalLowF !== null ? `${Math.round(climate.normalLowF)}°F` : "—"}
            </strong>
          </span>

          {comparison?.highDepartureF !== null && comparison?.highDepartureF !== undefined && (
            <span>
              High Δ:{" "}
              <strong
                className={
                  comparison.highDepartureF >= 10
                    ? "text-amber-300"
                    : comparison.highDepartureF <= -10
                      ? "text-cyan-300"
                      : "text-slate-200"
                }
              >
                {comparison.highDepartureF > 0 ? "+" : ""}
                {Math.round(comparison.highDepartureF)}°F
              </strong>
            </span>
          )}

          <span>
            Rec High:{" "}
            <strong className="text-amber-300">
              {climate.recordHighF !== null ? `${climate.recordHighF}°F` : "—"}
            </strong>
            {climate.recordHighYear && (
              <span className="text-slate-500"> ({climate.recordHighYear})</span>
            )}
          </span>

          <span>
            Rec Low:{" "}
            <strong className="text-cyan-300">
              {climate.recordLowF !== null ? `${climate.recordLowF}°F` : "—"}
            </strong>
            {climate.recordLowYear && (
              <span className="text-slate-500"> ({climate.recordLowYear})</span>
            )}
          </span>
        </div>
      </div>
    </section>
  );
}
