import type { DailyClimateNormalsAndRecords } from "@/lib/types/weather";
import { round } from "./units";

type RecordProximity = "broken" | "tied" | "near" | "none";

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
export function extractDailyRecords(rows: readonly (readonly [string, string, string])[]): {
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

function evaluateRecordProximity(
  observedF: number | null,
  recordF: number | null,
  direction: "high" | "low"
): { status: RecordProximity; marginF: number | null } {
  if (observedF === null || recordF === null) {
    return { status: "none", marginF: null };
  }
  const marginF = round(observedF - recordF, 1);
  const rounded = Math.round(observedF);
  if (direction === "high") {
    if (rounded > recordF) return { status: "broken", marginF };
    if (rounded === recordF) return { status: "tied", marginF };
    return { status: recordF - observedF <= 3.5 ? "near" : "none", marginF };
  }
  if (rounded < recordF) return { status: "broken", marginF };
  if (rounded === recordF) return { status: "tied", marginF };
  return { status: observedF - recordF <= 3.5 ? "near" : "none", marginF };
}

function formatRecordHeadline(
  climate: DailyClimateNormalsAndRecords,
  peakTempF: number | null,
  troughTempF: number | null,
  highStatus: RecordProximity,
  lowStatus: RecordProximity
): string | null {
  if (highStatus !== "none" && climate.recordHighF !== null && peakTempF !== null) {
    const verb = highStatus === "broken" ? "exceeds" : highStatus === "tied" ? "ties" : "threatens";
    return `${Math.round(peakTempF)}°F ${verb} the ${climate.dateLabel} record high of ${climate.recordHighF}°F (${climate.recordHighYear ?? "record"})`;
  }
  if (lowStatus !== "none" && climate.recordLowF !== null && troughTempF !== null) {
    const verb = lowStatus === "broken" ? "breaks" : lowStatus === "tied" ? "ties" : "threatens";
    return `${Math.round(troughTempF)}°F ${verb} the ${climate.dateLabel} record low of ${climate.recordLowF}°F (${climate.recordLowYear ?? "record"})`;
  }
  return null;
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

  const highEval = evaluateRecordProximity(peakTempF, climate.recordHighF, "high");
  const lowEval = evaluateRecordProximity(troughTempF, climate.recordLowF, "low");

  return {
    peakTempF,
    troughTempF,
    highDepartureF,
    lowDepartureF,
    recordHighStatus: highEval.status,
    recordLowStatus: lowEval.status,
    recordHighMarginF: highEval.marginF,
    recordLowMarginF: lowEval.marginF,
    headline: formatRecordHeadline(
      climate,
      peakTempF,
      troughTempF,
      highEval.status,
      lowEval.status
    ),
  };
}
