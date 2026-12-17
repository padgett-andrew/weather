import type { ActiveAlert } from "@/providers/nws/client";
import type {
  LocalStormReport,
  NexradFrame,
  SpcDayOutlookSummary,
} from "@/providers/iem/client";
import type {
  ModelSummaryRow,
  PrimaryAtmosphereSeries,
} from "@/providers/open-meteo/models";
import type {
  DailyForecastPoint,
  HourlyForecastPoint,
} from "@/providers/open-meteo/forecast";
import type { ParsedAfd } from "@/services/afd-parser";
import type { DailyClimateNormalsAndRecords } from "@/services/climate-context";
import type {
  HourlyEnsemblePoint,
  WindowAgreementSummary,
} from "@/services/ensemble-stats";
import type {
  MetroSpreadSummary,
  StationObservation,
} from "@/services/metro-spread";
import type { WinterRealitySummary } from "@/services/winter-metrics";

export interface ClimateApiResponse {
  readonly climate: DailyClimateNormalsAndRecords;
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

export interface ObservationsApiResponse {
  readonly location: string;
  readonly observations: readonly StationObservation[];
  readonly spread: MetroSpreadSummary;
  readonly alerts: readonly ActiveAlert[];
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

export interface EnsembleApiResponse {
  readonly lat: number;
  readonly lon: number;
  readonly timezone: string;
  readonly totalMembers: number;
  readonly modelCounts: Record<string, number>;
  readonly windows: {
    readonly h24: WindowAgreementSummary;
    readonly h48: WindowAgreementSummary;
    readonly h72: WindowAgreementSummary;
  };
  readonly hourly: readonly HourlyEnsemblePoint[];
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

export interface ModelsApiResponse {
  readonly lat: number;
  readonly lon: number;
  readonly timezone: string;
  readonly times: readonly string[];
  readonly models: readonly ModelSummaryRow[];
  readonly primarySeries: PrimaryAtmosphereSeries | null;
  readonly winter: WinterRealitySummary | null;
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

export interface AfdApiResponse {
  readonly afd: ParsedAfd | null;
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

export interface ConvectiveApiResponse {
  readonly lat: number;
  readonly lon: number;
  readonly spcDay1Category: string | null;
  readonly spcOutlooks: readonly SpcDayOutlookSummary[];
  readonly spcDay1GeoJson: unknown | null;
  readonly localStormReports: readonly LocalStormReport[];
  readonly nexradFrames: readonly NexradFrame[];
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

export interface ForecastApiResponse {
  readonly lat: number;
  readonly lon: number;
  readonly timezone: string;
  readonly sourceModel: string;
  readonly daily: readonly DailyForecastPoint[];
  readonly hourly: readonly HourlyForecastPoint[];
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

export function formatShortHour(iso: string): string {
  // Open-Meteo local timestamps arrive as "YYYY-MM-DDTHH:MM"
  const match = iso.match(/(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return iso;
  const [, , month, day, hourStr] = match;
  const hour = Number(hourStr);
  const ampm = hour >= 12 ? "p" : "a";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${Number(month)}/${Number(day)} ${h12}${ampm}`;
}

export function formatClockTime(
  iso: string | null | undefined,
  timeZone = "America/Chicago"
): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone,
      timeZoneName: "short",
    });
  } catch {
    return d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    });
  }
}

export function isTimestampStale(
  iso: string | null | undefined,
  maxAgeMinutes = 90
): boolean {
  if (!iso) return false;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return false;
  return Date.now() - ms > maxAgeMinutes * 60_000;
}
