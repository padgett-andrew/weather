"use client";

import type { ClimateApiResponse } from "@/lib/types/dashboard";

interface ClimateStripProps {
  readonly climateData: ClimateApiResponse | null;
}

/**
 * Quiet, editorial climatology footnote showing ACIS date normals and records.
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
    <div className="num flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl border border-border bg-surface-calm/70 px-4 py-2.5 text-xs text-muted">
      <span className="font-medium text-text-secondary">
        {climate.dateLabel} Climatology ({climate.stationId})
      </span>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {hasNormals && (
          <span>
            Normal{" "}
            <strong className="font-semibold text-text">
              {climate.normalHighF !== null
                ? `${Math.round(climate.normalHighF)}°`
                : "—"}{" "}
              /{" "}
              {climate.normalLowF !== null
                ? `${Math.round(climate.normalLowF)}°F`
                : "—"}
            </strong>
          </span>
        )}
        {hasRecords && (
          <span>
            Records{" "}
            <strong className="font-semibold text-text">
              {climate.recordHighF !== null ? `${climate.recordHighF}°` : "—"}
            </strong>
            {climate.recordHighYear ? ` (${climate.recordHighYear})` : ""} ·{" "}
            <strong className="font-semibold text-text">
              {climate.recordLowF !== null ? `${climate.recordLowF}°F` : "—"}
            </strong>
            {climate.recordLowYear ? ` (${climate.recordLowYear})` : ""}
          </span>
        )}
      </div>
    </div>
  );
}
