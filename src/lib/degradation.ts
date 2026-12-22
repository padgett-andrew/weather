import type {
  AfdApiResponse,
  AlertsApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";

export interface DegradationInputs {
  readonly alerts: AlertsApiResponse | null;
  readonly observations: ObservationsApiResponse | null;
  readonly forecast: ForecastApiResponse | null;
  readonly ensemble: EnsembleApiResponse | null;
  readonly models: ModelsApiResponse | null;
  readonly convective: ConvectiveApiResponse | null;
  readonly afd: AfdApiResponse | null;
  readonly climate: ClimateApiResponse | null;
}

export interface DegradationStatus {
  /** Primary data outages where a core forecast/observation view is missing. */
  readonly primaryOutages: readonly string[];
  /** Non-critical secondary gaps where primary data remains healthy. */
  readonly minorNotes: readonly string[];
}

function classifyObservations(
  observations: ObservationsApiResponse | null,
  primary: Set<string>,
  minor: Set<string>
): void {
  if (!observations || observations.degradedSources.length === 0) return;
  const obsList = observations.observations;
  const primaryStation = obsList.find((o) => o.role === "primary") ?? obsList[0];
  if (!primaryStation || primaryStation.status === "degraded") {
    primary.add("Observations");
    return;
  }
  const offlineRelievers = obsList.filter(
    (o) => o.stationId !== primaryStation.stationId && o.status === "degraded"
  ).length;
  if (offlineRelievers > 0) {
    minor.add(
      `${offlineRelievers} nearby ${offlineRelievers === 1 ? "station" : "stations"} offline`
    );
  }
}

function classifyGuidance(
  data: Pick<DegradationInputs, "forecast" | "models" | "ensemble">,
  primary: Set<string>,
  minor: Set<string>
): void {
  if ((data.forecast?.degradedSources.length ?? 0) > 0) {
    if ((data.forecast?.daily.length ?? 0) === 0) primary.add("Forecast");
    else minor.add("Partial forecast data");
  }
  if ((data.models?.degradedSources.length ?? 0) > 0) {
    const okCount = data.models!.models.filter((m) => m.status === "ok").length;
    if (okCount === 0) primary.add("Models");
    else minor.add("Some forecast models unavailable");
  }
  if ((data.ensemble?.degradedSources.length ?? 0) > 0) {
    if (data.ensemble!.totalMembers === 0) primary.add("Models");
    else minor.add("Partial ensemble guidance");
  }
}

function classifySecondary(
  data: Pick<DegradationInputs, "convective" | "afd" | "climate">,
  primary: Set<string>,
  minor: Set<string>
): void {
  if ((data.convective?.degradedSources.length ?? 0) > 0) {
    if ((data.convective?.nexradFrames.length ?? 0) === 0) primary.add("Radar");
    else minor.add("Storm outlook details unavailable");
  }
  if ((data.afd?.degradedSources.length ?? 0) > 0 && !data.afd?.afd) {
    primary.add("Discussion");
  }
  const clim = data.climate?.climate;
  if (
    (data.climate?.degradedSources.length ?? 0) > 0 &&
    clim?.normalHighF === null &&
    clim?.recordHighF === null
  ) {
    primary.add("Almanac");
  }
}

export function classifyDegradation(
  failedAreas: readonly string[],
  data: DegradationInputs
): DegradationStatus {
  const primary = new Set<string>(failedAreas);
  const minor = new Set<string>();

  if ((data.alerts?.degradedSources.length ?? 0) > 0) primary.add("Alerts");
  classifyObservations(data.observations, primary, minor);
  classifyGuidance(data, primary, minor);
  classifySecondary(data, primary, minor);

  return {
    primaryOutages: [...primary],
    minorNotes: [...minor],
  };
}

export function collectDegradedSources(
  clientErrors: readonly string[],
  responses: readonly ({ readonly degradedSources: readonly string[] } | null)[]
): string[] {
  const out = [...clientErrors];
  for (const res of responses) {
    if (res) out.push(...res.degradedSources);
  }
  return out;
}
