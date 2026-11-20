"use client";

import type { ClimateApiResponse } from "@/lib/types/dashboard";

interface ClimateStripProps {
  readonly climateData: ClimateApiResponse | null;
}

/**
 * Quiet, unobtrusive single-line climatology footnote. Full record/departure
 * context is passed to the AI Meteorologist briefing for narrative callouts.
 */
export function ClimateStrip({ climateData }: ClimateStripProps) {
  const climate = climateData?.climate;
  if (!climate) return null;

  const hasNormals =
    climate.normalHighF !== null || climate.normalLowF !== null;
  const hasRecords =
    climate.recordHighF !== null || climate.recordLowF !== null;
  if (!hasNormals && !hasRecords) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 font-mono text-[11px] text-slate-500">
      <span>{climate.dateLabel} climo ({climate.stationId}):</span>
      {hasNormals && (
        <span>
          Normal{" "}
          {climate.normalHighF !== null ? `${Math.round(climate.normalHighF)}°` : "—"}/
          {climate.normalLowF !== null ? `${Math.round(climate.normalLowF)}°F` : "—"}
        </span>
      )}
      {hasRecords && (
        <span>
          · Rec {climate.recordHighF !== null ? `${climate.recordHighF}°` : "—"}
          {climate.recordHighYear ? ` (${climate.recordHighYear})` : ""} /{" "}
          {climate.recordLowF !== null ? `${climate.recordLowF}°F` : "—"}
          {climate.recordLowYear ? ` (${climate.recordLowYear})` : ""}
        </span>
      )}
    </div>
  );
}
