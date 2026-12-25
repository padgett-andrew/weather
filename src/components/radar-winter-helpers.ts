import type {
  WinterMapApiResponse,
  WinterPrecipZoneKind,
  WpcStormDay,
} from "@/lib/types/dashboard";
import type { ActiveAlert, WinterRealitySummary } from "@/lib/types/weather";
import { shouldShowThermalProfile } from "@/services/domain/winter-metrics";

export type RadarMapMode = "radar" | "bands" | "shape";
export type WinterBandThreshold = "snow4" | "snow8" | "snow12" | "ice025" | "wso";

export interface WinterBandView {
  readonly threshold: WinterBandThreshold;
  readonly day: WpcStormDay;
  readonly showGrid: boolean;
}

const THRESHOLD_LABELS: Record<WinterBandThreshold, string> = {
  snow4: '4"+ snow',
  snow8: '8"+ snow',
  snow12: '12"+ snow',
  ice025: '0.25"+ ice',
  wso: "warning-level winter storm",
};

const PRECIP_ZONE_LABELS: Record<WinterPrecipZoneKind, string> = {
  rain: "Rain zone",
  snow: "Snow zone",
  mix: "Rain / snow transition zone",
  freezingRain: "Freezing rain / ice zone",
  heavySnow: "Heavy snow band",
};

export const thresholdDisplayLabel = (threshold: WinterBandThreshold): string =>
  THRESHOLD_LABELS[threshold];

export const precipZoneDisplayLabel = (kind: WinterPrecipZoneKind): string =>
  PRECIP_ZONE_LABELS[kind];

/**
 * Returns true only when winter storm bands, winter chart features, winter alerts,
 * or a wintry thermal profile exist—hiding Snow Bands & Storm Shape on dry/warm days.
 */
export function hasActiveWinterMapModes(params: {
  readonly winterMap: WinterMapApiResponse | null;
  readonly alerts: readonly ActiveAlert[];
  readonly winterSummary?: WinterRealitySummary | null;
}): boolean {
  const { winterMap, alerts, winterSummary } = params;
  if (winterMap) {
    if (winterMap.pwpfBands.length > 0 || winterMap.wsoBands.length > 0) return true;
    if (winterMap.regionalGrid.some((pt) => (pt.snow96hIn ?? 0) >= 0.5)) return true;
    if (winterMap.chartPrecip.some((zone) => zone.kind !== "rain")) return true;
  }
  if (alerts.some((alert) => /winter|snow|blizzard|ice|freez|frost|sleet/i.test(alert.event))) {
    return true;
  }
  return shouldShowThermalProfile(winterSummary ?? null);
}

export function parseNoaaMs(raw: string | null): number | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const iso =
    /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(trimmed) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed)
      ? `${trimmed.replace(/\s+/, "T")}Z`
      : trimmed;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function formatWeekday(ms: number | null, timeZone: string): string | null {
  if (ms === null) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone }).format(new Date(ms));
  } catch {
    return null;
  }
}

export function formatWinterDayWindow(
  isoStart: string | null,
  isoEnd: string | null,
  timeZone: string
): string | null {
  const startMs = parseNoaaMs(isoStart);
  const endMs = parseNoaaMs(isoEnd);
  const midpoint =
    startMs !== null && endMs !== null ? Math.round((startMs + endMs) / 2) : (startMs ?? endMs);
  return formatWeekday(midpoint, timeZone);
}

export function pickDefaultBandThreshold(winterMap: WinterMapApiResponse): WinterBandThreshold {
  if (winterMap.pwpfBands.some((band) => band.threshold === "snow4")) return "snow4";
  if (winterMap.pwpfBands.some((band) => band.threshold === "ice025")) return "ice025";
  return winterMap.wsoBands.length > 0 ? "wso" : "snow4";
}

export function getAvailablePwpfDays(
  winterMap: WinterMapApiResponse | null,
  threshold: WinterBandThreshold
): readonly WpcStormDay[] {
  if (!winterMap || threshold === "wso") return [];
  const seen = new Set(
    winterMap.pwpfBands.filter((band) => band.threshold === threshold).map((band) => band.day)
  );
  return ([1, 2, 3] as const).filter((day) => seen.has(day));
}

export function resolveEffectiveDay(
  winterMap: WinterMapApiResponse | null,
  days: readonly WpcStormDay[],
  selected: WpcStormDay
): WpcStormDay {
  if (days.includes(selected)) return selected;
  const active = winterMap?.activePwpfDay;
  return active && days.includes(active) ? active : (days[0] ?? active ?? 1);
}
