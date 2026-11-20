import { round } from "./units";

export type RecordProximity = "broken" | "tied" | "near" | "none";

export interface DailyClimateNormalsAndRecords {
  readonly stationId: string;
  readonly stationName: string;
  readonly dateLabel: string; // e.g. "Nov 20"
  readonly isoDate: string; // e.g. "2026-11-20"
  readonly normalHighF: number | null;
  readonly normalLowF: number | null;
  readonly recordHighF: number | null;
  readonly recordHighYear: number | null;
  readonly recordLowF: number | null;
  readonly recordLowYear: number | null;
  readonly periodStartYear: number | null;
}

export interface ClimateComparison {
  readonly peakTempF: number | null;
  readonly troughTempF: number | null;
  readonly highDepartureF: number | null;
  readonly lowDepartureF: number | null;
  readonly recordHighStatus: RecordProximity;
  readonly recordLowStatus: RecordProximity;
  readonly recordHighMarginF: number | null;
  readonly recordLowMarginF: number | null;
  readonly headline: string | null;
}

export function parseAcisNumber(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isNaN(raw) ? null : raw;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "M" || trimmed === "T" || trimmed === "S") {
    return null;
  }
  const num = Number(trimmed);
  return Number.isNaN(num) ? null : num;
}

/**
 * Extracts all-time daily record high and low (with most recent year on ties)
 * from ACIS yearly same-day rows: [["1872-11-20", "32", "18"], ...].
 */
export function extractDailyRecords(
  rows: readonly (readonly [string, string, string])[]
): {
  recordHighF: number | null;
  recordHighYear: number | null;
  recordLowF: number | null;
  recordLowYear: number | null;
  periodStartYear: number | null;
} {
  let recordHighF: number | null = null;
  let recordHighYear: number | null = null;
  let recordLowF: number | null = null;
  let recordLowYear: number | null = null;
  let periodStartYear: number | null = null;

  for (const [dateStr, rawMax, rawMin] of rows) {
    const year = Number(dateStr.slice(0, 4));
    if (Number.isNaN(year)) continue;

    const maxF = parseAcisNumber(rawMax);
    const minF = parseAcisNumber(rawMin);

    if ((maxF !== null || minF !== null) && periodStartYear === null) {
      periodStartYear = year;
    }

    if (maxF !== null && (recordHighF === null || maxF >= recordHighF)) {
      recordHighF = maxF;
      recordHighYear = year;
    }
    if (minF !== null && (recordLowF === null || minF <= recordLowF)) {
      recordLowF = minF;
      recordLowYear = year;
    }
  }

  return {
    recordHighF,
    recordHighYear,
    recordLowF,
    recordLowYear,
    periodStartYear,
  };
}

/**
 * Compares today's observed/forecast high and low temperatures against
 * daily 1991-2020 normals and all-time daily records.
 */
export function compareWithClimatology(
  climate: DailyClimateNormalsAndRecords,
  peakTempF: number | null,
  troughTempF: number | null
): ClimateComparison {
  const highDepartureF =
    peakTempF !== null && climate.normalHighF !== null
      ? round(peakTempF - climate.normalHighF, 1)
      : null;

  const lowDepartureF =
    troughTempF !== null && climate.normalLowF !== null
      ? round(troughTempF - climate.normalLowF, 1)
      : null;

  let recordHighStatus: RecordProximity = "none";
  let recordHighMarginF: number | null = null;
  if (peakTempF !== null && climate.recordHighF !== null) {
    const roundedPeak = Math.round(peakTempF);
    recordHighMarginF = round(peakTempF - climate.recordHighF, 1);
    if (roundedPeak > climate.recordHighF) recordHighStatus = "broken";
    else if (roundedPeak === climate.recordHighF) recordHighStatus = "tied";
    else if (climate.recordHighF - peakTempF <= 3.5) recordHighStatus = "near";
  }

  let recordLowStatus: RecordProximity = "none";
  let recordLowMarginF: number | null = null;
  if (troughTempF !== null && climate.recordLowF !== null) {
    const roundedTrough = Math.round(troughTempF);
    recordLowMarginF = round(troughTempF - climate.recordLowF, 1);
    if (roundedTrough < climate.recordLowF) recordLowStatus = "broken";
    else if (roundedTrough === climate.recordLowF) recordLowStatus = "tied";
    else if (troughTempF - climate.recordLowF <= 3.5) recordLowStatus = "near";
  }

  let headline: string | null = null;
  if (recordHighStatus !== "none" && climate.recordHighF !== null && peakTempF !== null) {
    const verb =
      recordHighStatus === "broken"
        ? "exceeds"
        : recordHighStatus === "tied"
          ? "ties"
          : "threatens";
    headline = `${Math.round(peakTempF)}°F ${verb} the ${climate.dateLabel} record high of ${climate.recordHighF}°F (${climate.recordHighYear ?? "record"})`;
  } else if (recordLowStatus !== "none" && climate.recordLowF !== null && troughTempF !== null) {
    const verb =
      recordLowStatus === "broken"
        ? "breaks"
        : recordLowStatus === "tied"
          ? "ties"
          : "threatens";
    headline = `${Math.round(troughTempF)}°F ${verb} the ${climate.dateLabel} record low of ${climate.recordLowF}°F (${climate.recordLowYear ?? "record"})`;
  }

  return {
    peakTempF,
    troughTempF,
    highDepartureF,
    lowDepartureF,
    recordHighStatus,
    recordLowStatus,
    recordHighMarginF,
    recordLowMarginF,
    headline,
  };
}
