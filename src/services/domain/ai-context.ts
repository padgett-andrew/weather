import type { LocationConfig } from "@/lib/config/locations";
import type {
  AfdApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
  WinterMapApiResponse,
} from "@/lib/types/dashboard";
import { compareWithClimatology } from "./climate-context";
import { deconstructPop } from "./pop-deconstruct";
import { cToF } from "./units";

export {
  aiBriefingSchema,
  aiInterpretRequestSchema,
  buildBriefingPrompt,
  MAX_QA_QUESTION_CHARS,
  METEOROLOGIST_SYSTEM_PROMPT,
} from "./ai-prompts";
export { auditSnapshotIntegrity } from "./snapshot-audit";

export interface MeteorologicalSnapshotInput {
  readonly location?: LocationConfig;
  readonly observations: ObservationsApiResponse | null;
  readonly forecast?: ForecastApiResponse | null;
  readonly ensemble: EnsembleApiResponse | null;
  readonly models: ModelsApiResponse | null;
  readonly afd: AfdApiResponse | null;
  readonly convective: ConvectiveApiResponse | null;
  readonly climate?: ClimateApiResponse | null;
  readonly winterMap?: WinterMapApiResponse | null;
  readonly degradedSources: readonly string[];
  readonly now?: Date;
}

function fmt(val: number | string | null | undefined, suffix = ""): string {
  if (val === null || val === undefined || val === "") return "unavailable";
  if (typeof val === "number" && !Number.isFinite(val)) return "unavailable";
  return `${val}${suffix}`;
}

function collectTodayModelTemps(modelsData: ModelsApiResponse | null, isoDate: string): number[] {
  const nbm =
    modelsData?.models.find((m) => m.modelId === "ncep_nbm_conus" && m.status === "ok") ??
    modelsData?.models.find((m) => m.status === "ok");
  if (!nbm) return [];

  const modelTimes = modelsData?.times ?? [];
  const todayTemps: number[] = [];
  for (let i = 0; i < modelTimes.length; i++) {
    const temp = nbm.hourlyTempF[i];
    if (modelTimes[i]?.startsWith(isoDate) && typeof temp === "number" && Number.isFinite(temp)) {
      todayTemps.push(temp);
    }
  }
  if (todayTemps.length > 0) return todayTemps;
  return [nbm.maxTemp24hF, nbm.minTemp24hF].filter((v): v is number => v !== null);
}

function collectTodayTempRange(
  input: MeteorologicalSnapshotInput,
  isoDate: string,
  primaryTemp: number | null
): { high: number | null; low: number | null } {
  const todayDaily = input.forecast?.daily.find((d) => d.date === isoDate);
  if (todayDaily && (todayDaily.tempMaxF !== null || todayDaily.tempMinF !== null)) {
    const highs = [primaryTemp, todayDaily.tempMaxF].filter((v): v is number => v !== null);
    const lows = [primaryTemp, todayDaily.tempMinF].filter((v): v is number => v !== null);
    return {
      high: highs.length > 0 ? Math.max(...highs) : null,
      low: lows.length > 0 ? Math.min(...lows) : null,
    };
  }

  const candidates = [
    ...(primaryTemp !== null ? [primaryTemp] : []),
    ...collectTodayModelTemps(input.models, isoDate),
  ];
  return {
    high: candidates.length > 0 ? Math.max(...candidates) : null,
    low: candidates.length > 0 ? Math.min(...candidates) : null,
  };
}

function appendClimateSection(
  lines: string[],
  input: MeteorologicalSnapshotInput,
  primaryStation: string
): void {
  const c = input.climate?.climate;
  if (
    !c ||
    (c.normalHighF === null &&
      c.normalLowF === null &&
      c.recordHighF === null &&
      c.recordLowF === null)
  ) {
    return;
  }

  const primaryTemp =
    input.observations?.observations.find((o) => o.stationId === primaryStation)?.tempF ??
    input.observations?.observations[0]?.tempF ??
    null;
  const { high, low } = collectTodayTempRange(input, c.isoDate, primaryTemp);
  const cmp = compareWithClimatology(c, high, low);

  const stationLabel = c.stationId || "unavailable";
  const periodLabel = c.periodStartYear ? `${c.periodStartYear}–present` : "historical";
  const highDep =
    cmp.highDepartureF !== null
      ? `${cmp.highDepartureF > 0 ? "+" : ""}${cmp.highDepartureF}°F`
      : "unavailable";
  lines.push(`\n[DAILY CLIMATOLOGY & RECORDS (${c.dateLabel}, ${stationLabel}, ${periodLabel})]`);
  lines.push(
    `- Normal High/Low (1991-2020): ${fmt(c.normalHighF, "°F")} / ${fmt(c.normalLowF, "°F")} | Today High Departure: ${highDep}`
  );
  lines.push(
    `- Record High: ${fmt(c.recordHighF, "°F")} (${c.recordHighYear ?? "unknown"}) [status: ${cmp.recordHighStatus}] | Record Low: ${fmt(c.recordLowF, "°F")} (${c.recordLowYear ?? "unknown"}) [status: ${cmp.recordLowStatus}]`
  );
  if (cmp.headline) lines.push(`- RECORD CALLOUT: ${cmp.headline}`);
}

function appendNwsSnowSection(
  lines: string[],
  nws: NonNullable<ForecastApiResponse["nwsSnow"]>
): void {
  lines.push(`\n[OFFICIAL NWS SNOWFALL] (NWS ${nws.office} grid ${nws.gridX},${nws.gridY})`);
  lines.push(
    `- 96h Official Snow: ${fmt(nws.totalSnow96hIn, '"')} | Ice: ${fmt(nws.totalIce96hIn, '"')} | QPF: ${fmt(nws.totalQpf96hIn, '"')} | Implied SLR: ${fmt(nws.impliedSlr, ":1")}`
  );
  if (nws.peakWindowStartIso && nws.peakWindowSnowIn !== null) {
    lines.push(
      `- Peak Bin: ${nws.peakWindowStartIso} to ${nws.peakWindowEndIso ?? "unavailable"} (${fmt(nws.peakWindowSnowIn, '"')})`
    );
  }
  for (const d of nws.daily.slice(0, 5)) {
    if ((d.snowIn ?? 0) >= 0.1 || (d.iceIn ?? 0) >= 0.01) {
      lines.push(
        `- ${d.date}: Snow ${fmt(d.snowIn, '"')} | Ice ${fmt(d.iceIn, '"')} | QPF ${fmt(d.qpfIn, '"')}`
      );
    }
  }
}

function appendForecastSection(lines: string[], forecastData?: ForecastApiResponse | null): void {
  const daily = forecastData?.daily ?? [];
  if (daily.length > 0) {
    lines.push(
      `\n[EXTENDED DAILY OUTLOOK] (${daily.length}d, ${forecastData?.sourceModel ?? "NWP"})`
    );
    for (const d of daily.slice(0, 7)) {
      const precip = d.precipProbMaxPct !== null ? `PoP ${d.precipProbMaxPct}%` : "PoP unavailable";
      const snow =
        d.snowfallSumIn !== null && d.snowfallSumIn >= 0.1 ? `, Snow ${d.snowfallSumIn}"` : "";
      lines.push(
        `- ${d.date}: High ${fmt(d.tempMaxF, "°F")} / Low ${fmt(d.tempMinF, "°F")} | ${precip}, QPF ${fmt(d.precipSumIn, '"')}${snow}`
      );
    }
  }
  if (forecastData?.nwsSnow) appendNwsSnowSection(lines, forecastData.nwsSnow);
}

function appendObservationsSection(
  lines: string[],
  observationsData: ObservationsApiResponse | null
): void {
  if (!observationsData) {
    lines.push(`\n[LOCAL METARs]: unavailable`);
    return;
  }
  const observations = observationsData.observations ?? [];
  const spread = observationsData.spread;
  const alerts = observationsData.alerts ?? [];
  lines.push(
    `\n[LOCAL METARs] (${spread?.reportingStations ?? 0}/${spread?.totalStations ?? observations.length} online, Metro ΔT: ${fmt(spread?.tempSpreadF, "°F")}, Peak Gust: ${fmt(spread?.maxGustMph, " mph")})`
  );
  for (const o of observations) {
    lines.push(
      o.status === "degraded"
        ? `- ${o.stationId}: degraded/unavailable`
        : `- ${o.stationId}: Temp ${fmt(o.tempF, "°F")}, DP ${fmt(o.dewpointF, "°F")}, Wind ${fmt(o.windMph, " mph")} (Gust ${fmt(o.windGustMph, " mph")}), Pres ${fmt(o.pressureHpa, " hPa")}, Sky: ${o.textDescription ?? "unavailable"}`
    );
  }
  lines.push(
    alerts.length > 0
      ? `[ACTIVE NWS ALERTS]: ${alerts.map((a) => `${a.event} (${a.severity}): ${a.headline ?? ""}`).join(" | ")}`
      : `[ACTIVE NWS ALERTS]: None`
  );
}

function appendEnsembleSection(lines: string[], input: MeteorologicalSnapshotInput): void {
  if (!input.ensemble?.windows) return;
  const { windows, totalMembers, modelCounts } = input.ensemble;
  const ps = input.models?.primarySeries;
  const pop = deconstructPop({
    window24h: windows.h24,
    times: ps?.times,
    timezone: input.location?.timezone ?? input.models?.timezone ?? input.ensemble.timezone,
    now: input.now,
    rainMm: ps?.rainMm ?? [],
    showersMm: ps?.showersMm ?? [],
    capeJKg: ps?.capeJKg ?? [],
    pressureMslHpa: ps?.pressureMslHpa ?? [],
  });

  lines.push(
    `\n[ENSEMBLE SPREAD] (${totalMembers ?? 0} runs: GEFS=${modelCounts?.gfs_seamless ?? 0}, ECMWF=${modelCounts?.ecmwf_ifs025 ?? 0}, ICON=${modelCounts?.icon_seamless ?? 0})`
  );
  lines.push(
    `- 24h Deconstruction: ${pop.headline} | Regime: ${pop.regime} | Convective Share: ${fmt(pop.convectiveSharePct, "%")} | Peak CAPE: ${fmt(pop.peakCapeJKg, " J/kg")} | 6h MSLP Trend: ${fmt(pop.pressureDelta6hHpa, " hPa")} (${pop.pressureTrend})`
  );
  const windowRows = [
    ["24h", windows.h24],
    ["48h", windows.h48],
    ["72h", windows.h72],
    ...(windows.h96 ? ([["96h", windows.h96]] as const) : []),
  ] as const;
  for (const [label, w] of windowRows) {
    if (!w) continue;
    const ex = w.snowExceedance;
    const exText =
      ex && ex.ge1Pct > 0
        ? ` | Snow Odds >=1"/${ex.ge1Pct}% >=4"/${ex.ge4Pct}% >=8"/${ex.ge8Pct}%`
        : "";
    lines.push(
      `- ${label}: Agreement ${fmt(w.agreementPct, "%")} (${w.wetMembers}/${w.validMembers} wet) | Uncond QPF P10/P50/P90: ${fmt(w.qpfIn?.p10)}/${fmt(w.qpfIn?.p50)}/${fmt(w.qpfIn?.p90)} in | Wet-Only QPF P50/P90: ${fmt(w.conditionalQpfIn?.p50)}/${fmt(w.conditionalQpfIn?.p90)} in | Snow P10/P50/P90: ${fmt(w.snowIn?.p10)}/${fmt(w.snowIn?.p50)}/${fmt(w.snowIn?.p90)} in${exText}`
    );
  }
}

function appendWinterProfileSection(lines: string[], modelsData: ModelsApiResponse): void {
  const w = modelsData.winter;
  if (!w) return;
  const min850F = cToF(w.minTemp850C);
  const max850F = cToF(w.maxTemp850C);
  const range850 =
    min850F !== null && max850F !== null
      ? `${min850F}°F (${w.minTemp850C}°C) to ${max850F}°F (${w.maxTemp850C}°C)`
      : "unavailable";
  const snowMeta =
    w.totalSnowIn !== undefined
      ? ` | ${w.windowHours ?? 96}h Snow: ${fmt(w.totalSnowIn, '"')} (Peak Rate: ${fmt(w.peakSnowRateInPerHr, '"/hr')})`
      : "";
  lines.push(
    `\n[THERMAL / WINTER PROFILE] (source: ${modelsData.primarySeries?.sourceModel ?? "NWP"})`
  );
  lines.push(
    `- Dominant P-Type: ${w.dominantPType} | Rain/Snow Line Risk: ${w.rainSnowLineRisk ? "YES" : "no"} | Implied SLR: ${fmt(w.estimatedSlr, ":1")} (${w.slrSource}) | 850 hPa Range: ${range850} | Min Freezing Level: ${fmt(w.minFreezingLevelFt, " ft")} | Refreeze Risk: ${w.refreezeRisk}${w.refreezeReason ? ` (${w.refreezeReason})` : ""}${snowMeta}`
  );
}

function formatModelComparisonLine(m: ModelsApiResponse["models"][number]): string {
  if (m.status === "degraded") return `- ${m.label}: unavailable`;
  const hasExt =
    m.qpf72hIn !== undefined ||
    m.qpf96hIn !== undefined ||
    m.snow72hIn !== undefined ||
    m.snow96hIn !== undefined;
  const qpf = `${fmt(m.qpf24hIn)}/${fmt(m.qpf48hIn)}${hasExt ? `/${fmt(m.qpf72hIn)}/${fmt(m.qpf96hIn)}` : ""}`;
  const snow = `${fmt(m.snow24hIn)}/${fmt(m.snow48hIn)}${hasExt ? `/${fmt(m.snow72hIn)}/${fmt(m.snow96hIn)}` : ""}`;
  const win = hasExt ? "24/48/72/96h" : "24h/48h";
  return `- ${m.label}: ${win} QPF ${qpf} in | ${win} Snow ${snow} in | 24h Temp ${fmt(m.minTemp24hF)}°F–${fmt(m.maxTemp24hF)}°F | Max Gust ${fmt(m.maxGust24hMph, " mph")} | Peak CAPE ${fmt(m.peakCape24hJKg, " J/kg")}`;
}

function appendModelsSection(lines: string[], modelsData: ModelsApiResponse | null): void {
  if (!modelsData) return;
  appendWinterProfileSection(lines, modelsData);
  lines.push(`\n[MULTI-MODEL COMPARISON]`);
  for (const m of modelsData.models ?? []) {
    lines.push(formatModelComparisonLine(m));
  }
}

function appendWinterMapSection(lines: string[], winterMap?: WinterMapApiResponse | null): void {
  const odds = winterMap?.pointOdds;
  if (!odds) return;
  const hasAny =
    odds.snow4PctRange ||
    odds.snow8PctRange ||
    odds.snow12PctRange ||
    odds.ice025PctRange ||
    odds.wsoPct !== null ||
    odds.precipTypeAtPoint;
  if (!hasAny) return;
  lines.push(`\n[WPC WINTER OUTLOOK & BANDS] (Day ${fmt(odds.activeDay)})`);
  lines.push(
    `- Snow >=4": ${fmt(odds.snow4PctRange)} | >=8": ${fmt(odds.snow8PctRange)} | >=12": ${fmt(odds.snow12PctRange)} | Ice >=0.25": ${fmt(odds.ice025PctRange)} | WSO Warning Odds: ${fmt(odds.wsoPct, "%")} | Chart Precip Zone: ${fmt(odds.precipTypeAtPoint)}`
  );
}

function appendConvectiveSection(lines: string[], convective: ConvectiveApiResponse | null): void {
  if (!convective) return;
  const lsrs = convective.localStormReports ?? [];
  lines.push(
    `\n[CONVECTIVE / SPC]: Day 1 Category: ${convective.spcDay1Category ?? "unavailable"} | 24h Local Storm Reports (~100 mi): ${lsrs.length}`
  );
  for (const r of lsrs.slice(0, 6)) {
    lines.push(
      `- LSR: ${r.type}${r.magnitude ? ` (${r.magnitude})` : ""} at ${r.location} (${r.validAt ?? ""})`
    );
  }
}

function appendAfdSection(
  lines: string[],
  afdData: AfdApiResponse | null,
  fallbackOffice: string
): void {
  const afd = afdData?.afd;
  if (!afd) return;
  const afdOffice = afd.issuingOffice || fallbackOffice;
  lines.push(
    `\n[NWS ${afdOffice} AFD] (Issued ${afd.issuedAt ?? "unknown"}, Forecaster ${afd.forecaster ?? "unknown"})`
  );
  if (afd.keyMessages) {
    lines.push(`Key Messages:\n${afd.keyMessages.slice(0, 1200)}`);
  }
  if (afd.shortTerm) {
    lines.push(`Short Term Excerpt:\n${afd.shortTerm.slice(0, 1300)}`);
  } else if (afd.discussion) {
    lines.push(`Discussion Excerpt:\n${afd.discussion.slice(0, 2200)}`);
  }
  if (afd.longTerm) {
    lines.push(`Long Term Excerpt:\n${afd.longTerm.slice(0, 1400)}`);
  }
}

function resolveSnapshotTimestamp(input: MeteorologicalSnapshotInput): string {
  if (input.now) return input.now.toISOString();
  return (
    input.observations?.fetchedAt ??
    input.forecast?.fetchedAt ??
    input.models?.fetchedAt ??
    input.ensemble?.fetchedAt ??
    input.afd?.fetchedAt ??
    input.convective?.fetchedAt ??
    input.climate?.fetchedAt ??
    "unavailable"
  );
}

/**
 * Serializes the live dashboard state into a compact, deterministic
 * meteorological briefing snapshot for LLM interpretation. Strictly distinguishes
 * missing values ("unavailable") from zero.
 */
export function buildMeteorologicalSnapshot(input: MeteorologicalSnapshotInput): string {
  const locName = input.location
    ? `${input.location.name}, ${input.location.state}`
    : "Minneapolis, MN";
  const office = input.location?.nwsOffice ?? "MPX";
  const radar = input.location?.nexradSite ?? "KMPX";
  const primaryStation = input.location
    ? (input.location.stations[0]?.id ?? "unavailable")
    : "KMSP";

  const lines: string[] = [
    `LOCATION: ${locName} (NWS ${office} | NEXRAD ${radar} | Primary: ${primaryStation})`,
    `SNAPSHOT_GENERATED_UTC: ${resolveSnapshotTimestamp(input)}`,
  ];

  if (input.degradedSources.length > 0) {
    lines.push(`DEGRADED_SOURCES: ${input.degradedSources.join("; ")}`);
  }

  appendClimateSection(lines, input, primaryStation);
  appendObservationsSection(lines, input.observations);
  appendForecastSection(lines, input.forecast);
  appendEnsembleSection(lines, input);
  appendModelsSection(lines, input.models);
  appendWinterMapSection(lines, input.winterMap);
  appendConvectiveSection(lines, input.convective);
  appendAfdSection(lines, input.afd, office);

  return lines.join("\n").slice(0, 11500);
}
