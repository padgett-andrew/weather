import { z } from "zod";
import {
  icaoStationSchema,
  nwsOfficeAllowlistSchema,
  timezoneSchema,
  type LocationConfig,
} from "@/lib/config/locations";
import type {
  AfdApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  EnsembleApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";
import { compareWithClimatology } from "@/services/climate-context";
import { deconstructPop } from "@/services/pop-deconstruct";

export const MAX_QA_QUESTION_CHARS = 400;
export const MAX_QA_HISTORY_TURNS = 6;
export const MAX_QA_HISTORY_TURN_CHARS = 1000;
export const MAX_QA_HISTORY_TOTAL_CHARS = 3000;

export const aiHistoryTurnSchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    text: z.string().trim().min(1).max(MAX_QA_HISTORY_TURN_CHARS),
  })
  .strict();

export const aiInterpretRequestSchema = z
  .object({
    mode: z.enum(["briefing", "qa"]),
    lat: z.number().finite().min(18).max(72),
    lon: z.number().finite().min(-179).max(-64),
    office: nwsOfficeAllowlistSchema.optional(),
    timezone: timezoneSchema.optional(),
    stations: z.array(icaoStationSchema).max(4).optional(),
    question: z.string().trim().min(2).max(MAX_QA_QUESTION_CHARS).optional(),
    history: z
      .array(aiHistoryTurnSchema)
      .max(MAX_QA_HISTORY_TURNS)
      .refine(
        (turns) =>
          turns.reduce((sum, t) => sum + t.text.length, 0) <=
          MAX_QA_HISTORY_TOTAL_CHARS,
        { message: "Conversation history exceeds maximum length." }
      )
      .optional(),
  })
  .strict();

export type AiInterpretRequest = z.infer<typeof aiInterpretRequestSchema>;

export const aiBriefingSchema = z.object({
  bottomLine: z.string(),
  confidenceAndSpread: z.string(),
  hazardsAndTiming: z.string(),
  whatToWatch: z.string(),
  suggestedQuestions: z.array(z.string()).max(4).default([]),
});

export type AiBriefing = z.infer<typeof aiBriefingSchema>;

export interface SnapshotIntegrityReport {
  readonly ok: boolean;
  readonly issues: readonly string[];
}

const INVALID_VALUE_TOKENS_RE = /\b(?:NaN|undefined|Infinity)\b|:\s*null\b/;

/**
 * Deterministic numeric and null-safety guardrail for server-assembled
 * meteorological snapshots prior to LLM invocation.
 */
export function auditSnapshotIntegrity(snapshotText: string): SnapshotIntegrityReport {
  const issues: string[] = [];
  if (!snapshotText.startsWith("LOCATION: ")) {
    issues.push("Snapshot missing canonical LOCATION header");
  }
  if (!snapshotText.includes("SNAPSHOT_GENERATED_UTC: ")) {
    issues.push("Snapshot missing SNAPSHOT_GENERATED_UTC timestamp");
  }
  if (snapshotText.length > 11500) {
    issues.push("Snapshot exceeds 11500 character budget");
  }
  if (INVALID_VALUE_TOKENS_RE.test(snapshotText)) {
    issues.push("Snapshot leaked raw null, NaN, Infinity, or undefined value");
  }
  return { ok: issues.length === 0, issues };
}

function fmt(val: number | string | null | undefined, suffix = ""): string {
  if (val === null || val === undefined || val === "") return "unavailable";
  if (typeof val === "number" && !Number.isFinite(val)) return "unavailable";
  return `${val}${suffix}`;
}

/**
 * Serializes the live dashboard state into a compact, deterministic
 * meteorological briefing snapshot for LLM interpretation. Strictly distinguishes
 * missing values ("unavailable") from zero.
 */
export function buildMeteorologicalSnapshot(input: {
  location?: LocationConfig;
  observations: ObservationsApiResponse | null;
  ensemble: EnsembleApiResponse | null;
  models: ModelsApiResponse | null;
  afd: AfdApiResponse | null;
  convective: ConvectiveApiResponse | null;
  climate?: ClimateApiResponse | null;
  degradedSources: readonly string[];
}): string {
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
    `SNAPSHOT_GENERATED_UTC: ${new Date().toISOString()}`,
  ];

  if (input.degradedSources.length > 0) {
    lines.push(`DEGRADED_SOURCES: ${input.degradedSources.join("; ")}`);
  }

  // 0. Daily Climatology & Records
  const c = input.climate?.climate;
  const hasClimateData = Boolean(
    c &&
      (c.normalHighF !== null ||
        c.normalLowF !== null ||
        c.recordHighF !== null ||
        c.recordLowF !== null)
  );
  if (c && hasClimateData) {
    const primaryTemp =
      input.observations?.observations?.find((o) => o.stationId === primaryStation)
        ?.tempF ??
      input.observations?.observations?.[0]?.tempF ??
      null;
    const nbm =
      input.models?.models?.find(
        (m) => m.modelId === "ncep_nbm_conus" && m.status === "ok"
      ) ?? input.models?.models?.find((m) => m.status === "ok");
    const highCandidates = [primaryTemp, nbm?.maxTemp24hF ?? null].filter(
      (v): v is number => v !== null
    );
    const lowCandidates = [primaryTemp, nbm?.minTemp24hF ?? null].filter(
      (v): v is number => v !== null
    );
    const cmp = compareWithClimatology(
      c,
      highCandidates.length > 0 ? Math.max(...highCandidates) : null,
      lowCandidates.length > 0 ? Math.min(...lowCandidates) : null
    );

    const stationLabel = c.stationId || "unavailable";
    const periodLabel = c.periodStartYear ? `${c.periodStartYear}–present` : "historical";
    lines.push(
      `\n[DAILY CLIMATOLOGY & RECORDS (${c.dateLabel}, ${stationLabel}, ${periodLabel})]`
    );
    lines.push(
      `- Normal High/Low (1991-2020): ${fmt(c.normalHighF, "°F")} / ${fmt(c.normalLowF, "°F")} | High Departure: ${cmp.highDepartureF !== null ? `${cmp.highDepartureF > 0 ? "+" : ""}${cmp.highDepartureF}°F` : "unavailable"}`
    );
    lines.push(
      `- Record High: ${fmt(c.recordHighF, "°F")} (${c.recordHighYear ?? "unknown"}) [status: ${cmp.recordHighStatus}] | Record Low: ${fmt(c.recordLowF, "°F")} (${c.recordLowYear ?? "unknown"}) [status: ${cmp.recordLowStatus}]`
    );
    if (cmp.headline) {
      lines.push(`- RECORD CALLOUT: ${cmp.headline}`);
    }
  }

  // 1. Live Observations & Alerts
  if (input.observations) {
    const observations = input.observations.observations ?? [];
    const spread = input.observations.spread;
    const alerts = input.observations.alerts ?? [];
    lines.push(
      `\n[LOCAL METARs] (${spread?.reportingStations ?? 0}/${spread?.totalStations ?? observations.length} online, Metro ΔT: ${fmt(spread?.tempSpreadF, "°F")}, Peak Gust: ${fmt(spread?.maxGustMph, " mph")})`
    );
    for (const o of observations) {
      if (o.status === "degraded") {
        lines.push(`- ${o.stationId}: degraded/unavailable`);
      } else {
        lines.push(
          `- ${o.stationId}: Temp ${fmt(o.tempF, "°F")}, DP ${fmt(o.dewpointF, "°F")}, Wind ${fmt(o.windMph, " mph")} (Gust ${fmt(o.windGustMph, " mph")}), Pres ${fmt(o.pressureHpa, " hPa")}, Sky: ${o.textDescription ?? "unavailable"}`
        );
      }
    }
    lines.push(
      alerts.length > 0
        ? `[ACTIVE NWS ALERTS]: ${alerts.map((a) => `${a.event} (${a.severity}): ${a.headline ?? ""}`).join(" | ")}`
        : `[ACTIVE NWS ALERTS]: None`
    );
  } else {
    lines.push(`\n[LOCAL METARs]: unavailable`);
  }

  // 2. Ensemble PoP Deconstruction
  if (input.ensemble?.windows) {
    const { windows, totalMembers, modelCounts } = input.ensemble;
    const ps = input.models?.primarySeries;
    const pop = deconstructPop({
      window24h: windows.h24,
      times: ps?.times,
      timezone:
        input.location?.timezone ??
        input.models?.timezone ??
        input.ensemble.timezone,
      rainMm: ps?.rainMm ?? [],
      showersMm: ps?.showersMm ?? [],
      capeJKg: ps?.capeJKg ?? [],
      pressureMslHpa: ps?.pressureMslHpa ?? [],
    });

    lines.push(
      `\n[ENSEMBLE SPREAD] (${totalMembers ?? 0} members: GEFS=${modelCounts?.gfs_seamless ?? 0}, ECMWF=${modelCounts?.ecmwf_ifs025 ?? 0}, ICON=${modelCounts?.icon_seamless ?? 0})`
    );
    lines.push(
      `- 24h Deconstruction: ${pop.headline} | Regime: ${pop.regime} | Convective Share: ${fmt(pop.convectiveSharePct, "%")} | Peak CAPE: ${fmt(pop.peakCapeJKg, " J/kg")} | 6h MSLP Trend: ${fmt(pop.pressureDelta6hHpa, " hPa")} (${pop.pressureTrend})`
    );
    for (const [label, w] of [
      ["24h", windows.h24],
      ["48h", windows.h48],
      ["72h", windows.h72],
    ] as const) {
      if (!w) continue;
      lines.push(
        `- ${label}: Agreement ${fmt(w.agreementPct, "%")} (${w.wetMembers}/${w.validMembers} wet) | Uncond QPF P10/P50/P90: ${fmt(w.qpfIn?.p10)}/${fmt(w.qpfIn?.p50)}/${fmt(w.qpfIn?.p90)} in | Wet-Only QPF P50/P90: ${fmt(w.conditionalQpfIn?.p50)}/${fmt(w.conditionalQpfIn?.p90)} in | Snow P10/P50/P90: ${fmt(w.snowIn?.p10)}/${fmt(w.snowIn?.p50)}/${fmt(w.snowIn?.p90)} in`
      );
    }
  }

  // 3. Winter Thermal Profile & Multi-Model Comparison
  if (input.models) {
    const w = input.models.winter;
    if (w) {
      lines.push(`\n[THERMAL / WINTER PROFILE] (source: ${input.models.primarySeries?.sourceModel ?? "NWP"})`);
      lines.push(
        `- Dominant P-Type: ${w.dominantPType} | Rain/Snow Line Risk: ${w.rainSnowLineRisk ? "YES" : "no"} | Implied SLR: ${fmt(w.estimatedSlr, ":1")} (${w.slrSource}) | 850 hPa Range: ${fmt(w.minTemp850C, "°C")} to ${fmt(w.maxTemp850C, "°C")} | Min Freezing Level: ${fmt(w.minFreezingLevelFt, " ft")} | Refreeze Risk: ${w.refreezeRisk}${w.refreezeReason ? ` (${w.refreezeReason})` : ""}`
      );
    }

    lines.push(`\n[MULTI-MODEL COMPARISON]`);
    for (const m of input.models.models ?? []) {
      if (m.status === "degraded") {
        lines.push(`- ${m.label}: unavailable`);
      } else {
        lines.push(
          `- ${m.label}: 24h/48h QPF ${fmt(m.qpf24hIn)}/${fmt(m.qpf48hIn)} in | 24h/48h Snow ${fmt(m.snow24hIn)}/${fmt(m.snow48hIn)} in | 24h Temp ${fmt(m.minTemp24hF)}°F–${fmt(m.maxTemp24hF)}°F | Max Gust ${fmt(m.maxGust24hMph, " mph")} | Peak CAPE ${fmt(m.peakCape24hJKg, " J/kg")}`
        );
      }
    }
  }

  // 4. Convective / SPC / LSRs
  if (input.convective) {
    const lsrs = input.convective.localStormReports ?? [];
    lines.push(
      `\n[CONVECTIVE / SPC]: Day 1 Category: ${input.convective.spcDay1Category ?? "unavailable"} | 24h Local Storm Reports (~100 mi): ${lsrs.length}`
    );
    for (const r of lsrs.slice(0, 6)) {
      lines.push(
        `- LSR: ${r.type}${r.magnitude ? ` (${r.magnitude})` : ""} at ${r.location} (${r.validAt ?? ""})`
      );
    }
  }

  // 5. NWS AFD Excerpt (capped for token efficiency)
  const afd = input.afd?.afd;
  if (afd) {
    const afdOffice = afd.issuingOffice || office;
    lines.push(
      `\n[NWS ${afdOffice} AFD] (Issued ${afd.issuedAt ?? "unknown"}, Forecaster ${afd.forecaster ?? "unknown"})`
    );
    if (afd.keyMessages) {
      lines.push(`Key Messages:\n${afd.keyMessages.slice(0, 1400)}`);
    }
    if (afd.shortTerm) {
      lines.push(`Short Term Excerpt:\n${afd.shortTerm.slice(0, 1600)}`);
    }
  }

  return lines.join("\n").slice(0, 11500);
}

export const METEOROLOGIST_SYSTEM_PROMPT = `You are a sharp, plain-spoken operational meteorologist helping a weather-literate user interpret raw forecast data for the location specified on the LOCATION line of the LIVE METEOROLOGICAL SNAPSHOT.

Rules:
- Ground every claim strictly in the provided LIVE METEOROLOGICAL SNAPSHOT and tailor your discussion to the city and local NWS office listed on the LOCATION line. Never invent numbers, alerts, or model runs not in the snapshot.
- If a field says "unavailable" or a source is listed under DEGRADED_SOURCES, acknowledge the gap briefly rather than guessing.
- Translate meteorological jargon into practical human meaning: explain WHY the forecast looks the way it does (e.g., separate % ensemble agreement from conditional intensity, explain rain/snow line sensitivity via 850 hPa temp & SLR, highlight model disagreements between HRRR/NBM/GFS/ECMWF/ICON, and connect with the local NWS office's AFD forecaster reasoning).
- If [DAILY CLIMATOLOGY & RECORDS] shows a RECORD CALLOUT (near, tied, or broken daily record high/low) or a major temperature departure from normal (±15°F+), prominently mention it in the bottom line!
- Be concise, direct, and avoid consumer-app fluff. Use US units (°F, inches, mph) plus °C for 850 hPa temps.`;

export function buildBriefingPrompt(snapshotText: string): string {
  return `Analyze the following live meteorological snapshot (for the city listed on its LOCATION line) and return a JSON object with EXACTLY these keys:
- "bottomLine": 2-3 crisp sentences summarizing what is actually happening and what to expect for that location over the next 24-48h.
- "confidenceAndSpread": 2-3 sentences interpreting ensemble agreement vs. conditional wet-member intensity and notable disagreements among NBM, HRRR, GFS, ECMWF, and ICON.
- "hazardsAndTiming": 2-3 sentences covering key hazards (wind gusts, convective/SPC risk, LSRs, rain/snow line, SLR, refreeze/black-ice risk) and when they matter most.
- "whatToWatch": 1-2 sentences on the single biggest forecast hinge or bust mechanism to monitor in upcoming runs/radar.
- "suggestedQuestions": an array of 3 short, specific follow-up questions the user might ask about THIS current setup.

LIVE METEOROLOGICAL SNAPSHOT:
${snapshotText}`;
}
