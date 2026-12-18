import type { MetroSpreadSummary, StationObservation } from "@/lib/types/weather";
import { round } from "./units";

export function summarizeMetroSpread(
  observations: readonly StationObservation[],
  primaryStationId = "KMSP"
): MetroSpreadSummary {
  const validTemps = observations
    .map((o) => o.tempF)
    .filter((t): t is number => t !== null && !Number.isNaN(t));

  const validGusts = observations
    .map((o) => o.windGustMph ?? o.windMph)
    .filter((g): g is number => g !== null && !Number.isNaN(g));

  const tempMinF = validTemps.length > 0 ? Math.min(...validTemps) : null;
  const tempMaxF = validTemps.length > 0 ? Math.max(...validTemps) : null;
  const tempSpreadF = tempMinF !== null && tempMaxF !== null ? round(tempMaxF - tempMinF, 1) : null;

  return {
    primaryStationId,
    tempMinF,
    tempMaxF,
    tempSpreadF,
    maxGustMph: validGusts.length > 0 ? Math.max(...validGusts) : null,
    reportingStations: observations.filter((o) => o.status === "ok").length,
    totalStations: observations.length,
  };
}
