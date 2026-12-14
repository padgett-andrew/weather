import type {
  ClimateApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";
import type { HourlyForecastPoint } from "@/providers/open-meteo/forecast";
import type { ModelSummaryRow } from "@/providers/open-meteo/models";
import { deconstructPop, type PopDeconstruction } from "./pop-deconstruct";
import { formatHourTick } from "./forecast-utils";
import { round } from "./units";

export type NuanceTone =
  | "accent"
  | "sage"
  | "teal"
  | "amber"
  | "violet"
  | "rose"
  | "neutral";

export interface DewPointComfort {
  readonly label: string;
  readonly tone: NuanceTone;
  readonly detail: string;
  readonly dewpointF: number | null;
}

export interface PrecipTimingSummary {
  readonly hasWetWindow: boolean;
  readonly summary: string;
  readonly peakProbPct: number | null;
  readonly windowLabel: string | null;
  readonly totalExpectedIn: number | null;
}

export interface ModelConsensusSummary {
  readonly label: string;
  readonly tone: NuanceTone;
  readonly detail: string;
  readonly tempSpreadF: number | null;
  readonly qpfSpreadIn: number | null;
  readonly activeCount: number;
}

export interface DeterministicBriefingBullet {
  readonly title: string;
  readonly detail: string;
  readonly tone: NuanceTone;
}

export interface WeatherNuanceSnapshot {
  readonly deconstruction: PopDeconstruction | null;
  readonly decisionHeadline: string;
  readonly decisionDetail: string;
  readonly decisionTone: NuanceTone;
  readonly agreementPct: number | null;
  readonly wetMembers: number;
  readonly validMembers: number;
  readonly conditionalP50In: number | null;
  readonly conditionalP90In: number | null;
  readonly dewPointComfort: DewPointComfort;
  readonly precipTiming: PrecipTimingSummary;
  readonly modelConsensus: ModelConsensusSummary;
  readonly climateDepartureF: number | null;
  readonly bullets: readonly DeterministicBriefingBullet[];
}

export function describeDewPointComfort(
  dewpointF: number | null,
  tempF: number | null
): DewPointComfort {
  if (dewpointF === null || Number.isNaN(dewpointF)) {
    return {
      label: "Awaiting obs",
      tone: "neutral",
      detail: "Dew point measures actual moisture in the air, independent of temperature.",
      dewpointF: null,
    };
  }

  const dp = Math.round(dewpointF);
  const spread =
    tempF !== null && !Number.isNaN(tempF) ? Math.round(tempF - dewpointF) : null;

  if (dp < 25) {
    return {
      label: "Very dry / crisp",
      tone: "accent",
      detail: `Dew point ${dp}°F indicates arid air — sharp radiative cooling after sunset.`,
      dewpointF: dp,
    };
  }
  if (dp < 50) {
    return {
      label: "Crisp & comfortable",
      tone: "sage",
      detail:
        spread !== null && spread <= 4
          ? `Dew point ${dp}°F sits close to air temp — mist or patchy fog possible despite cool air.`
          : `Dew point ${dp}°F keeps air feeling fresh with zero mugginess.`,
      dewpointF: dp,
    };
  }
  if (dp < 60) {
    return {
      label: "Comfortable",
      tone: "sage",
      detail: `Dew point ${dp}°F sits in the sweet spot for outdoor activity.`,
      dewpointF: dp,
    };
  }
  if (dp < 65) {
    return {
      label: "Noticeably humid",
      tone: "teal",
      detail: `Dew point ${dp}°F starts to slow evaporative cooling during exertion.`,
      dewpointF: dp,
    };
  }
  if (dp < 70) {
    return {
      label: "Muggy",
      tone: "amber",
      detail: `Dew point ${dp}°F feels sticky and feeds diurnal thunderstorm buoyancy.`,
      dewpointF: dp,
    };
  }
  return {
    label: "Oppressive / tropical",
    tone: "rose",
    detail: `Dew point ${dp}°F signals deep moisture — elevated heat-stress and heavy downpour potential.`,
    dewpointF: dp,
  };
}

export function findPrecipWindows(
  hourly: readonly HourlyForecastPoint[]
): PrecipTimingSummary {
  const next24 = hourly.slice(0, 24);
  if (next24.length === 0) {
    return {
      hasWetWindow: false,
      summary: "Hourly timing pending",
      peakProbPct: null,
      windowLabel: null,
      totalExpectedIn: null,
    };
  }

  const probs = next24
    .map((h) => h.precipProbPct)
    .filter((v): v is number => v !== null && !Number.isNaN(v));
  const peakProbPct = probs.length > 0 ? Math.max(...probs) : null;

  const precipVals = next24
    .map((h) => h.precipIn)
    .filter((v): v is number => v !== null && !Number.isNaN(v));
  const totalExpectedIn =
    precipVals.length > 0
      ? round(precipVals.reduce((sum, v) => sum + v, 0), 2)
      : null;

  // Find contiguous wet windows where PoP >= 25% or measurable hourly QPF >= 0.01"
  const windows: Array<{ startIdx: number; endIdx: number; peakProb: number }> =
    [];
  let activeStart: number | null = null;
  let activePeak = 0;

  for (let i = 0; i < next24.length; i++) {
    const pt = next24[i]!;
    const wet = (pt.precipProbPct ?? 0) >= 25 || (pt.precipIn ?? 0) >= 0.01;
    if (wet) {
      if (activeStart === null) {
        activeStart = i;
        activePeak = pt.precipProbPct ?? 0;
      } else {
        activePeak = Math.max(activePeak, pt.precipProbPct ?? 0);
      }
    } else if (activeStart !== null) {
      windows.push({ startIdx: activeStart, endIdx: i - 1, peakProb: activePeak });
      activeStart = null;
      activePeak = 0;
    }
  }
  if (activeStart !== null) {
    windows.push({
      startIdx: activeStart,
      endIdx: next24.length - 1,
      peakProb: activePeak,
    });
  }

  if (windows.length === 0) {
    return {
      hasWetWindow: false,
      summary:
        peakProbPct !== null && peakProbPct > 0
          ? `Mostly dry next 24h (hourly ceiling ${peakProbPct}%)`
          : "Dry across the next 24 hours",
      peakProbPct,
      windowLabel: "Dry 24h",
      totalExpectedIn,
    };
  }

  // Pick the highest-probability window as the headline timing window
  const primary = [...windows].sort((a, b) => b.peakProb - a.peakProb)[0]!;
  const startStr = formatHourTick(next24[primary.startIdx]!.validTime, false);
  const endStr = formatHourTick(next24[primary.endIdx]!.validTime, false);
  const windowLabel =
    primary.startIdx === primary.endIdx
      ? `Around ${startStr}`
      : `${startStr} – ${endStr}`;

  const qpfNote =
    totalExpectedIn !== null && totalExpectedIn >= 0.01
      ? ` · ~${totalExpectedIn.toFixed(2)}" est.`
      : "";
  const extraNote =
    windows.length > 1 ? ` (+${windows.length - 1} secondary window)` : "";

  return {
    hasWetWindow: true,
    summary: `Best precip window ${windowLabel} (peak ${primary.peakProb}%${qpfNote})${extraNote}`,
    peakProbPct,
    windowLabel,
    totalExpectedIn,
  };
}

export function computeModelConsensus(
  models: readonly ModelSummaryRow[]
): ModelConsensusSummary {
  const active = models.filter((m) => m.status === "ok");
  if (active.length < 2) {
    return {
      label: active.length === 1 ? "Single model" : "Pending",
      tone: "neutral",
      detail: "Comparing NBM, HRRR, GFS, ECMWF IFS, and ICON once models load.",
      tempSpreadF: null,
      qpfSpreadIn: null,
      activeCount: active.length,
    };
  }

  const maxTemps = active
    .map((m) => m.maxTemp24hF)
    .filter((v): v is number => v !== null && !Number.isNaN(v));
  const qpfs = active
    .map((m) => m.qpf24hIn)
    .filter((v): v is number => v !== null && !Number.isNaN(v));

  const tempSpreadF =
    maxTemps.length >= 2
      ? round(Math.max(...maxTemps) - Math.min(...maxTemps), 1)
      : null;
  const qpfSpreadIn =
    qpfs.length >= 2 ? round(Math.max(...qpfs) - Math.min(...qpfs), 2) : null;

  if (
    (qpfSpreadIn !== null && qpfSpreadIn >= 0.35) ||
    (tempSpreadF !== null && tempSpreadF >= 7)
  ) {
    return {
      label: "Divergent models",
      tone: "amber",
      detail: `${active.length} NWP suites disagree (${tempSpreadF ?? "—"}°F temp / ${qpfSpreadIn?.toFixed(2) ?? "—"}" QPF spread) — expect forecast revisions.`,
      tempSpreadF,
      qpfSpreadIn,
      activeCount: active.length,
    };
  }

  if (
    (qpfSpreadIn !== null && qpfSpreadIn >= 0.15) ||
    (tempSpreadF !== null && tempSpreadF >= 4)
  ) {
    return {
      label: "Moderate agreement",
      tone: "accent",
      detail: `${active.length} suites align on the pattern with modest detail spread (${tempSpreadF ?? "—"}°F / ${qpfSpreadIn?.toFixed(2) ?? "—"}").`,
      tempSpreadF,
      qpfSpreadIn,
      activeCount: active.length,
    };
  }

  return {
    label: "High agreement",
    tone: "sage",
    detail: `${active.length} suites tightly clustered (${tempSpreadF ?? "—"}°F temp · ${qpfSpreadIn?.toFixed(2) ?? "—"}" QPF spread).`,
    tempSpreadF,
    qpfSpreadIn,
    activeCount: active.length,
  };
}

export function buildWeatherNuanceSnapshot(params: {
  readonly observations: ObservationsApiResponse | null;
  readonly forecast: ForecastApiResponse | null;
  readonly ensemble: EnsembleApiResponse | null;
  readonly models: ModelsApiResponse | null;
  readonly climate: ClimateApiResponse | null;
}): WeatherNuanceSnapshot {
  const primaryObs =
    params.observations?.observations.find((o) => o.role === "primary") ??
    params.observations?.observations[0] ??
    null;

  const h24 = params.ensemble?.windows.h24 ?? null;
  const ps = params.models?.primarySeries ?? null;
  const deconstruction = h24
    ? deconstructPop({
        window24h: h24,
        rainMm: ps?.rainMm ?? [],
        showersMm: ps?.showersMm ?? [],
        capeJKg: ps?.capeJKg ?? [],
        pressureMslHpa: ps?.pressureMslHpa ?? [],
      })
    : null;

  const dewPointComfort = describeDewPointComfort(
    primaryObs?.dewpointF ?? params.forecast?.hourly[0]?.dewpointF ?? null,
    primaryObs?.tempF ?? params.forecast?.hourly[0]?.tempF ?? null
  );
  const precipTiming = findPrecipWindows(params.forecast?.hourly ?? []);
  const modelConsensus = computeModelConsensus(params.models?.models ?? []);

  const todayForecast = params.forecast?.daily[0] ?? null;
  const normalHigh = params.climate?.climate.normalHighF ?? null;
  const climateDepartureF =
    todayForecast?.tempMaxF !== null &&
    todayForecast?.tempMaxF !== undefined &&
    normalHigh !== null
      ? Math.round(todayForecast.tempMaxF - normalHigh)
      : null;

  const agreementPct = h24?.agreementPct ?? null;
  const conditionalP50In = h24?.conditionalQpfIn.p50 ?? null;
  const conditionalP90In = h24?.conditionalQpfIn.p90 ?? null;

  let decisionHeadline = "Gathering live meteorological context";
  let decisionDetail =
    "Separating precipitation odds from conditional intensity, timing windows, and model spread.";
  let decisionTone: NuanceTone = "accent";

  if (deconstruction) {
    decisionHeadline = deconstruction.headline;
    decisionDetail = deconstruction.detail;
    if (deconstruction.storyType === "dry-high-confidence") {
      decisionTone = "sage";
    } else if (deconstruction.storyType === "boom-or-bust-miss") {
      decisionTone = "amber";
    } else if (deconstruction.storyType === "widespread-significant") {
      decisionTone = "rose";
    } else if (deconstruction.storyType === "light-scattered-cells") {
      decisionTone = "teal";
    } else {
      decisionTone = "accent";
    }
  }

  const bullets: DeterministicBriefingBullet[] = [];

  bullets.push({
    title: "Precipitation reality (PoP × Intensity)",
    detail:
      agreementPct !== null
        ? `${agreementPct}% of ${h24?.validMembers ?? 0} ensemble members produce measurable precip in the next 24h; wet members average ${conditionalP50In !== null ? `${conditionalP50In.toFixed(2)}"` : "0.00\""} (P90 ${conditionalP90In !== null ? `${conditionalP90In.toFixed(2)}"` : "—"}). ${precipTiming.summary}.`
        : precipTiming.summary,
    tone: decisionTone,
  });

  bullets.push({
    title: "Air mass & dew point comfort",
    detail: dewPointComfort.detail,
    tone: dewPointComfort.tone,
  });

  bullets.push({
    title: "Multi-model consensus",
    detail: modelConsensus.detail,
    tone: modelConsensus.tone,
  });

  if (params.models?.winter?.refreezeReason) {
    bullets.push({
      title: "Winter thermal & refreeze signal",
      detail: params.models.winter.refreezeReason,
      tone: params.models.winter.refreezeRisk === "high" ? "rose" : "amber",
    });
  }

  if (climateDepartureF !== null && normalHigh !== null) {
    const dir =
      climateDepartureF > 0
        ? `${climateDepartureF}°F warmer than`
        : climateDepartureF < 0
          ? `${Math.abs(climateDepartureF)}°F cooler than`
          : "right on";
    bullets.push({
      title: "Seasonal climate context",
      detail: `Forecast high runs ${dir} the ${params.climate?.climate.dateLabel ?? "date"} normal of ${Math.round(normalHigh)}°F.`,
      tone: Math.abs(climateDepartureF) >= 12 ? "amber" : "neutral",
    });
  }

  return {
    deconstruction,
    decisionHeadline,
    decisionDetail,
    decisionTone,
    agreementPct,
    wetMembers: h24?.wetMembers ?? 0,
    validMembers: h24?.validMembers ?? 0,
    conditionalP50In,
    conditionalP90In,
    dewPointComfort,
    precipTiming,
    modelConsensus,
    climateDepartureF,
    bullets,
  };
}
