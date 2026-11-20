import { round } from "./units";

export interface StationObservation {
  readonly stationId: string;
  readonly stationName: string;
  readonly role: "primary" | "reliever";
  readonly observedAt: string | null;
  readonly tempF: number | null;
  readonly dewpointF: number | null;
  readonly windMph: number | null;
  readonly windGustMph: number | null;
  readonly windDirDeg: number | null;
  readonly pressureHpa: number | null;
  readonly visibilityMi: number | null;
  readonly textDescription: string | null;
  readonly status: "ok" | "degraded";
  readonly error?: string;
}

export interface MetroSpreadSummary {
  readonly primaryStationId: string;
  readonly tempMinF: number | null;
  readonly tempMaxF: number | null;
  readonly tempSpreadF: number | null;
  readonly maxGustMph: number | null;
  readonly reportingStations: number;
  readonly totalStations: number;
}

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
  const tempSpreadF =
    tempMinF !== null && tempMaxF !== null
      ? round(tempMaxF - tempMinF, 1)
      : null;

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
