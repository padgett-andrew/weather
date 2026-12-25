import type {
  ActiveAlert,
  AirQualitySummary,
  DailyClimateNormalsAndRecords,
  DailyForecastPoint,
  HourlyEnsemblePoint,
  HourlyForecastPoint,
  LocalStormReport,
  MetroSpreadSummary,
  ModelSummaryRow,
  NexradFrame,
  NwsGridpointSnowSummary,
  ParsedAfd,
  PrimaryAtmosphereSeries,
  SpcDayOutlookSummary,
  StationObservation,
  WindowAgreementSummary,
  WinterRealitySummary,
} from "./weather";

export type WeatherTab = "today" | "radar" | "models" | "discussion";

export interface ClimateApiResponse {
  readonly climate: DailyClimateNormalsAndRecords;
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

export interface AlertsApiResponse {
  readonly location: string;
  readonly alerts: readonly ActiveAlert[];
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
    readonly h96?: WindowAgreementSummary;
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
  readonly nwsSnow?: NwsGridpointSnowSummary | null;
  readonly airQuality?: AirQualitySummary | null;
  readonly degradedSources: readonly string[];
  readonly fetchedAt: string;
}

export type WpcStormDay = 1 | 2 | 3;

export type WinterPrecipZoneKind = "snow" | "mix" | "rain" | "freezingRain" | "heavySnow";

export type WinterGeoJsonGeometry =
  | { readonly type: "Point"; readonly coordinates: readonly number[] }
  | { readonly type: "LineString"; readonly coordinates: readonly (readonly number[])[] }
  | {
      readonly type: "MultiLineString";
      readonly coordinates: readonly (readonly (readonly number[])[])[];
    }
  | {
      readonly type: "Polygon";
      readonly coordinates: readonly (readonly (readonly number[])[])[];
    }
  | {
      readonly type: "MultiPolygon";
      readonly coordinates: readonly (readonly (readonly (readonly number[])[])[])[];
    };

export interface WpcProbBandFeature {
  readonly threshold: "snow4" | "snow8" | "snow12" | "ice025";
  readonly day: WpcStormDay;
  readonly riskLevel: 1 | 2 | 3;
  readonly label: string;
  readonly probRangeText: string;
  readonly validStart: string | null;
  readonly validEnd: string | null;
  readonly geometry: WinterGeoJsonGeometry;
}

export interface WpcWsoFeature {
  readonly probPct: number;
  readonly label: string;
  readonly validTime: string | null;
  readonly geometry: WinterGeoJsonGeometry;
}

export interface WpcChartPrecipFeature {
  readonly kind: WinterPrecipZoneKind;
  readonly day: WpcStormDay;
  readonly label: string;
  readonly geometry: WinterGeoJsonGeometry;
}

export interface WpcChartFrontFeature {
  readonly kind: "cold" | "warm" | "stationary" | "occluded" | "trough";
  readonly day: WpcStormDay;
  readonly label: string;
  readonly geometry: WinterGeoJsonGeometry;
}

export interface WpcChartCenterFeature {
  readonly kind: "low" | "high";
  readonly day: WpcStormDay;
  readonly pressureHpa: number | null;
  readonly lat: number;
  readonly lon: number;
}

export interface RegionalSnowPoint {
  readonly lat: number;
  readonly lon: number;
  readonly label: string | null;
  readonly snow96hIn: number | null;
  readonly rain96hIn: number | null;
  readonly precip96hIn: number | null;
}

export interface WpcPointOdds {
  readonly snow4PctRange: string | null;
  readonly snow8PctRange: string | null;
  readonly snow12PctRange: string | null;
  readonly ice025PctRange: string | null;
  readonly wsoPct: number | null;
  readonly activeDay: WpcStormDay | null;
  readonly precipTypeAtPoint: WinterPrecipZoneKind | null;
}

export interface WinterMapApiResponse {
  readonly fetchedAt: string;
  readonly activePwpfDay: WpcStormDay | null;
  readonly activeChartDay: WpcStormDay | null;
  readonly pwpfBands: readonly WpcProbBandFeature[];
  readonly wsoBands: readonly WpcWsoFeature[];
  readonly chartPrecip: readonly WpcChartPrecipFeature[];
  readonly chartFronts: readonly WpcChartFrontFeature[];
  readonly chartCenters: readonly WpcChartCenterFeature[];
  readonly regionalGrid: readonly RegionalSnowPoint[];
  readonly pointOdds: WpcPointOdds;
  readonly degradedSources: readonly string[];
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

export function isTimestampStale(iso: string | null | undefined, maxAgeMinutes = 90): boolean {
  if (!iso) return false;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return false;
  return Date.now() - ms > maxAgeMinutes * 60_000;
}
