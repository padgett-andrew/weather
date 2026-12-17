import type { SemanticTone } from "@/components/ui/Primitives";

export interface MeteorologyExplainer {
  readonly id: string;
  readonly title: string;
  readonly category: string;
  readonly tone: SemanticTone;
  readonly currentReading?: string;
  readonly whatItIs: string;
  readonly howTodayReads: string;
  readonly whyItMatters: string;
}

export function buildPopRealityExplainer(params: {
  readonly agreementPct: number | null;
  readonly wetMembers: number;
  readonly validMembers: number;
  readonly conditionalP50In: number | null;
  readonly conditionalP90In: number | null;
}): MeteorologyExplainer {
  const reading =
    params.agreementPct !== null
      ? `${params.agreementPct}% wet (${params.wetMembers}/${params.validMembers}) · If it hits: ${params.conditionalP50In !== null ? `${params.conditionalP50In.toFixed(2)}"` : "dry"}${params.conditionalP90In !== null ? ` (P90 ${params.conditionalP90In.toFixed(2)}")` : ""}`
      : "Ensemble data loading";

  let howTodayReads = "Waiting for ensemble totals to separate coverage from intensity.";
  if (params.agreementPct !== null) {
    if (params.agreementPct < 15) {
      howTodayReads =
        "Nearly all ensemble runs stay dry over the next 24 hours, pointing to high confidence in dry weather.";
    } else if (params.agreementPct < 50 && (params.conditionalP50In ?? 0) >= 0.25) {
      howTodayReads =
        "Fewer than half of ensemble runs bring measurable precipitation, but the wetter runs produce meaningful totals—making storm track the main uncertainty.";
    } else if (params.agreementPct < 50) {
      howTodayReads =
        "Only a minority of ensemble runs bring precipitation, and even the wet scenarios stay light.";
    } else if ((params.conditionalP50In ?? 0) >= 0.35) {
      howTodayReads =
        "A majority of ensemble runs agree on measurable precipitation with solid totals, raising confidence in a wet period.";
    } else {
      howTodayReads =
        "Most ensemble runs agree on measurable precipitation, though expected totals remain modest.";
    }
  }

  return {
    id: "pop-reality",
    title: "Beyond “30% Chance of Rain”",
    category: "Precipitation Nuance",
    tone: "accent",
    currentReading: reading,
    whatItIs:
      "Standard weather apps collapse two completely different questions—'Will it hit my neighborhood?' and 'How hard will it rain if it does?'—into a single percentage. Here we separate ensemble agreement from conditional wet-member rainfall (P50 & P90).",
    howTodayReads,
    whyItMatters:
      "A 30% chance of 0.04\" drizzle is a completely different decision from a 30% chance of a 0.75\" storm track grazing your city. Separating probability from conditional intensity tells you whether to ignore a sprinkle or keep a raincoat handy.",
  };
}

export function buildDewPointExplainer(params: {
  readonly dewpointF: number | null;
  readonly comfortLabel: string;
}): MeteorologyExplainer {
  return {
    id: "dew-point",
    title: "Why Dew Point Beats Humidity %",
    category: "Air Mass & Comfort",
    tone: "teal",
    currentReading:
      params.dewpointF !== null
        ? `${params.dewpointF}°F · ${params.comfortLabel}`
        : params.comfortLabel,
    whatItIs:
      "Dew point is the temperature to which air must cool to reach saturation. Unlike relative humidity (which swings wildly as temperature rises and falls), dew point directly measures the actual amount of water vapor in the air.",
    howTodayReads:
      params.dewpointF !== null
        ? "Below 55°F feels crisp; 60–65°F turns noticeably humid; above 70°F feels oppressive."
        : "Waiting on live or hourly dew point observations.",
    whyItMatters:
      "90% relative humidity on a 38°F morning feels crisp and chilly, while 55% relative humidity on a 92°F afternoon (dew point 73°F) feels miserable. Dew point gives you an honest, temperature-independent comfort scale.",
  };
}

export function buildEnsembleSpreadExplainer(params: {
  readonly totalMembers: number;
  readonly p10: number | null;
  readonly p50: number | null;
  readonly p90: number | null;
}): MeteorologyExplainer {
  return {
    id: "ensemble-spread",
    title: "Reading Ensemble Spread (P10 / P50 / P90)",
    category: "Uncertainty & Spread",
    tone: "violet",
    currentReading:
      params.p50 !== null
        ? `72h P10 ${params.p10 ?? "—"}" · P50 ${params.p50}" · P90 ${params.p90 ?? "—"}"`
        : `${params.totalMembers} ensemble members`,
    whatItIs:
      "Instead of trusting a single deterministic computer run, meteorological centers run 100+ slightly perturbed simulations (GEFS, ECMWF ENS, ICON-EPS) to map the range of realistic outcomes.",
    howTodayReads:
      "P50 is the middle-of-the-road median, P10 represents the drier lower bound (90% of members are wetter), and P90 represents the wetter upper-tail scenario (10% of members exceed it).",
    whyItMatters:
      "A tight P10–P90 band means high predictability; a wide fan means the storm track or banding is still shifting and a single headline number would give false precision.",
  };
}

export function buildModelConsensusExplainer(params: {
  readonly label: string;
  readonly detail: string;
}): MeteorologyExplainer {
  return {
    id: "model-consensus",
    title: "Model Comparison (NBM, HRRR, GFS, ECMWF, ICON)",
    category: "Weather Models",
    tone: "accent",
    currentReading: params.label,
    whatItIs:
      "Each weather model uses different physics, horizontal resolution, and data assimilation. HRRR (3 km) excels at 0–18h thunderstorm & band placement; ECMWF IFS and ICON excel at 2–7 day synoptic storm tracks; NBM statistically blends dozens of models.",
    howTodayReads: params.detail,
    whyItMatters:
      "When independent global and high-resolution models converge, confidence is genuinely high. When HRRR or ECMWF diverges from GFS, you can see the exact fork in the road before consumer apps abruptly flip.",
  };
}

const PTYPE_DISPLAY: Record<string, string> = {
  "all-snow": "All Snow",
  "mixed-rain-snow": "Rain / Snow Line Risk",
  "freezing-rain-risk": "Freezing Rain Risk",
  "all-rain": "All Rain",
  dry: "Dry",
  unknown: "Unavailable",
};

export function buildThermalSlrExplainer(params: {
  readonly pTypeLabel: string;
  readonly slr: number | null;
}): MeteorologyExplainer {
  const displayLabel = PTYPE_DISPLAY[params.pTypeLabel] ?? params.pTypeLabel;
  return {
    id: "thermal-slr",
    title: "Thermal Profile & Snow-to-Liquid Ratio",
    category: "Winter Weather",
    tone: "amber",
    currentReading:
      params.slr !== null
        ? `${displayLabel} · ${params.slr}:1 ratio`
        : displayLabel,
    whatItIs:
      "Precipitation type depends on the vertical temperature column—not just surface temperature. The 850 hPa level (~5,000 ft aloft) reveals whether an elevated warm layer (> 32°F) will melt snow into rain, sleet, or freezing rain.",
    howTodayReads:
      "Comparing surface temperature against 850 hPa temperature highlights marginal rain/snow boundaries, black-ice refreeze risk after meltwater cools below 32°F, and whether snow will be heavy/wet (8:1) or dry/fluffy (15:1+).",
    whyItMatters:
      "The same 0.50\" of liquid precipitation produces 3.5 inches of heavy slush at 7:1 ratio or 8 inches of fluffy powder at 16:1—and a slight warm layer aloft can turn snow into hazardous freezing rain.",
  };
}

export function buildAfdExplainer(nwsOffice: string): MeteorologyExplainer {
  return {
    id: "nws-afd",
    title: `NWS ${nwsOffice} Area Forecast Discussion`,
    category: "Forecaster Reasoning",
    tone: "sage",
    whatItIs:
      "Several times a day, local National Weather Service meteorologists publish a plain-text Area Forecast Discussion (AFD) explaining why they chose specific temperatures, precip odds, and headlines—and which models they distrust.",
    howTodayReads:
      "Start with Key Messages for the 20-second summary, then jump to Short Term or Long Term when you want to read the local forecaster's exact reasoning.",
    whyItMatters:
      "Algorithms miss local lake/river microclimates, subtle frontal timing errors, and known model biases. The AFD is the highest-signal human commentary in US weather.",
  };
}
