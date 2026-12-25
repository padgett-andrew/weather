/**
 * Leaf domain value types shared across providers, pure domain services,
 * application orchestration, HTTP routes, and SolidJS UI components.
 *
 * Invariant: this module has ZERO internal imports outside `src/lib/types/`.
 */

export type SemanticTone = "accent" | "sage" | "teal" | "amber" | "violet" | "rose" | "neutral";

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

export interface ActiveAlert {
  readonly id: string;
  readonly event: string;
  readonly severity: string;
  readonly headline: string | null;
  readonly description: string | null;
  readonly instruction: string | null;
  readonly onset: string | null;
  readonly expires: string | null;
  readonly senderName: string | null;
  readonly geometry: unknown | null;
}

export interface AfdSection {
  readonly key: string;
  readonly title: string;
  readonly body: string;
}

export interface ParsedAfd {
  readonly productId: string;
  readonly issuingOffice: string;
  readonly issuedAt: string | null;
  readonly keyMessages: string | null;
  readonly shortTerm: string | null;
  readonly longTerm: string | null;
  readonly discussion: string | null;
  readonly aviation: string | null;
  readonly forecaster: string | null;
  readonly sections: readonly AfdSection[];
  readonly rawText: string;
}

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

export interface EnsembleMemberSeries {
  /** Member identifier, e.g. "ecmwf_ifs025_member01" */
  readonly memberId: string;
  readonly model: string;
  /** Hourly liquid-equivalent precipitation in mm (null = missing) */
  readonly precipMm: readonly (number | null)[];
  /** Hourly snowfall in cm (null = missing) */
  readonly snowfallCm: readonly (number | null)[];
}

export interface PercentileBand {
  readonly p10: number | null;
  readonly p50: number | null;
  readonly p90: number | null;
  readonly min: number | null;
  readonly max: number | null;
  readonly validMembers: number;
}

export interface HourlyEnsemblePoint {
  readonly validTime: string;
  readonly precipIn: PercentileBand;
  readonly cumulativePrecipIn: PercentileBand;
  readonly cumulativeSnowIn: PercentileBand;
  /** Fraction (0..100) of valid members with measurable precip this hour */
  readonly agreementPct: number | null;
}

export interface SnowExceedanceOdds {
  readonly ge1Pct: number;
  readonly ge2Pct: number;
  readonly ge4Pct: number;
  readonly ge6Pct: number;
  readonly ge8Pct: number;
  readonly ge12Pct: number;
}

export interface WindowAgreementSummary {
  readonly hours: number;
  readonly totalMembers: number;
  readonly validMembers: number;
  readonly wetMembers: number;
  /** Percentage (0..100) of valid members with >= 0.01 in total precip in window */
  readonly agreementPct: number | null;
  /** Unconditional cumulative QPF percentiles (inches) across all valid members */
  readonly qpfIn: PercentileBand;
  /** Conditional QPF percentiles (inches) computed ONLY across wet members */
  readonly conditionalQpfIn: PercentileBand;
  /** Unconditional cumulative snowfall percentiles (inches) */
  readonly snowIn: PercentileBand;
  /** Conditional snowfall percentiles (inches) among members with >= 0.1 in snow */
  readonly conditionalSnowIn: PercentileBand;
  /** Fraction (0..100) of valid snow members exceeding key accumulation thresholds */
  readonly snowExceedance?: SnowExceedanceOdds | null;
}

export interface NwsGridpointSnowBin {
  readonly startIso: string;
  readonly endIso: string;
  readonly snowIn: number | null;
  readonly iceIn: number | null;
  readonly qpfIn: number | null;
}

export interface NwsGridpointDailySnow {
  readonly date: string;
  readonly snowIn: number | null;
  readonly iceIn: number | null;
  readonly qpfIn: number | null;
}

export interface NwsGridpointSnowSummary {
  readonly office: string;
  readonly gridX: number;
  readonly gridY: number;
  readonly updatedAt: string | null;
  readonly totalSnow96hIn: number | null;
  readonly totalIce96hIn: number | null;
  readonly totalQpf96hIn: number | null;
  readonly impliedSlr: number | null;
  readonly peakWindowStartIso: string | null;
  readonly peakWindowEndIso: string | null;
  readonly peakWindowSnowIn: number | null;
  readonly daily: readonly NwsGridpointDailySnow[];
  readonly bins: readonly NwsGridpointSnowBin[];
}

export interface DailyForecastPoint {
  readonly date: string; // "YYYY-MM-DD"
  readonly weatherCode: number | null;
  readonly tempMaxF: number | null;
  readonly tempMinF: number | null;
  readonly feelsLikeMaxF: number | null;
  readonly feelsLikeMinF: number | null;
  readonly precipProbMaxPct: number | null;
  readonly precipSumIn: number | null;
  readonly snowfallSumIn: number | null;
  readonly windMaxMph: number | null;
  readonly windGustMaxMph: number | null;
  readonly windDirDominantDeg: number | null;
  readonly uvIndexMax: number | null;
  readonly cloudCoverMeanPct: number | null;
  readonly sunrise: string | null;
  readonly sunset: string | null;
}

export interface HourlyForecastPoint {
  readonly validTime: string; // "YYYY-MM-DDTHH:MM"
  readonly date: string; // "YYYY-MM-DD"
  readonly tempF: number | null;
  readonly feelsLikeF: number | null;
  readonly dewpointF: number | null;
  readonly humidityPct: number | null;
  readonly precipProbPct: number | null;
  readonly precipIn: number | null;
  readonly snowfallIn: number | null;
  readonly weatherCode: number | null;
  readonly cloudCoverPct: number | null;
  readonly windMph: number | null;
  readonly windGustMph: number | null;
  readonly windDirDeg: number | null;
  readonly isDay: boolean;
}

export interface ModelSummaryRow {
  readonly modelId: string;
  readonly label: string;
  readonly status: "ok" | "degraded";
  readonly error?: string;
  readonly qpf24hIn: number | null;
  readonly qpf48hIn: number | null;
  readonly qpf72hIn?: number | null;
  readonly qpf96hIn?: number | null;
  readonly snow24hIn: number | null;
  readonly snow48hIn: number | null;
  readonly snow72hIn?: number | null;
  readonly snow96hIn?: number | null;
  readonly minTemp24hF: number | null;
  readonly maxTemp24hF: number | null;
  readonly maxGust24hMph: number | null;
  readonly peakCape24hJKg: number | null;
  readonly hourlyPrecipIn: readonly (number | null)[];
  readonly hourlySnowIn?: readonly (number | null)[];
  readonly hourlyTempF: readonly (number | null)[];
}

export interface PrimaryAtmosphereSeries {
  readonly sourceModel: string;
  readonly times: readonly string[];
  readonly temp2mC: readonly (number | null)[];
  readonly temp850C: readonly (number | null)[];
  readonly freezingLevelM: readonly (number | null)[];
  readonly precipMm: readonly (number | null)[];
  readonly rainMm: readonly (number | null)[];
  readonly showersMm: readonly (number | null)[];
  readonly snowfallCm: readonly (number | null)[];
  readonly pressureMslHpa: readonly (number | null)[];
  readonly capeJKg: readonly (number | null)[];
  readonly windGustsMph: readonly (number | null)[];
}

export type PTypeRisk =
  "dry" | "all-snow" | "mixed-rain-snow" | "freezing-rain-risk" | "all-rain" | "unknown";

export type RefreezeRisk = "none" | "watch" | "high";

export interface HourlyThermalPoint {
  readonly validTime: string;
  readonly temp2mF: number | null;
  readonly temp850C: number | null;
  readonly freezingLevelFt: number | null;
  readonly precipIn: number | null;
  readonly snowIn: number | null;
  readonly pTypeRisk: PTypeRisk;
}

export interface WinterRealitySummary {
  /** Implied SLR (e.g. 12.5 means 12.5:1) from model snow/QPF or 850 hPa thermal estimate */
  readonly estimatedSlr: number | null;
  readonly slrSource: "model-ratio" | "thermal-estimate" | "none";
  readonly minTemp850C: number | null;
  readonly maxTemp850C: number | null;
  readonly minFreezingLevelFt: number | null;
  readonly rainSnowLineRisk: boolean;
  readonly dominantPType: PTypeRisk;
  readonly refreezeRisk: RefreezeRisk;
  readonly refreezeReason: string | null;
  readonly totalSnowIn?: number | null;
  readonly totalPrecipIn?: number | null;
  readonly windowHours?: number;
  readonly peakSnowRateInPerHr?: number | null;
  readonly peakSnowTime?: string | null;
  readonly hourly: readonly HourlyThermalPoint[];
}

export interface RadarTileSource {
  readonly url: string;
  readonly kind: "wms" | "xyz";
  readonly layers?: string;
  readonly timeMode?: "point" | "window";
}

export interface NexradFrame {
  readonly id: string;
  readonly label: string;
  readonly minutesAgo: number;
  readonly tileUrlTemplate: string;
  readonly wmsLayers?: string;
  readonly wmsTimeMode?: "point" | "window";
  readonly fallbackSources?: readonly RadarTileSource[];
}

export interface LocalStormReport {
  readonly type: string;
  readonly magnitude: string | null;
  readonly location: string;
  readonly validAt: string | null;
  readonly remark: string | null;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly distanceMiles?: number;
}

export interface SpcDayOutlookSummary {
  readonly day: number;
  readonly category: string;
  readonly issuedAt: string | null;
  readonly expiresAt: string | null;
}

export interface AirQualitySummary {
  readonly usAqi: number | null;
  readonly category: string;
  readonly tone: SemanticTone;
  readonly pm25: number | null;
  readonly ozone: number | null;
}

export interface GeocodedLocation {
  readonly id: string;
  readonly name: string;
  readonly state: string;
  readonly county: string | null;
  readonly countryCode?: string;
  readonly country?: string;
  readonly lat: number;
  readonly lon: number;
  readonly timezone: string;
}

export interface LocationPreviewItem {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
  readonly tempF: number | null;
  readonly tempMaxF: number | null;
  readonly tempMinF: number | null;
  readonly weatherCode: number | null;
  readonly isDay: boolean;
  readonly conditionLabel: string;
  readonly highlight?: string | null;
}

export interface AiBriefing {
  readonly bottomLine: string;
  readonly confidenceAndSpread: string;
  readonly hazardsAndTiming: string;
  readonly whatToWatch: string;
  readonly suggestedQuestions: readonly string[];
}

export interface UpcomingStormBriefing {
  readonly headline: string;
  readonly timingSummary: string;
  readonly snowRangeText: string;
  readonly nwsOfficialText: string | null;
  readonly exceedanceText: string | null;
  readonly uncertaintyText: string;
  readonly impactsText: string | null;
  readonly snowP10In: number | null;
  readonly snowP50In: number | null;
  readonly snowP90In: number | null;
  readonly nwsOfficialSnowIn: number | null;
  readonly modelMinSnowIn: number | null;
  readonly modelMaxSnowIn: number | null;
  readonly peakDayLabel: string | null;
  readonly tone: "advisory" | "watch" | "warning";
  readonly hasSpatialBands: boolean;
}
