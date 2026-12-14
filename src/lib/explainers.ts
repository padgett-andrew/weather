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
  readonly reference: string;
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
      ? `${params.agreementPct}% wet members (${params.wetMembers}/${params.validMembers}) · If it hits: ${params.conditionalP50In !== null ? `${params.conditionalP50In.toFixed(2)}"` : "dry"} median`
      : "Ensemble data loading";

  return {
    id: "pop-reality",
    title: "Beyond “30% Chance of Rain”",
    category: "Precipitation Nuance",
    tone: "accent",
    currentReading: reading,
    whatItIs:
      "Standard weather apps collapse two completely different questions—'Will it hit my neighborhood?' and 'How hard will it rain if it does?'—into a single PoP percentage. Here we separate ensemble member agreement from conditional wet-member rainfall (P50 & P90).",
    howTodayReads:
      params.agreementPct !== null
        ? `${params.agreementPct}% of ${params.validMembers} GEFS, ECMWF, and ICON ensemble members produce measurable precipitation in the next 24 hours. Looking only at the wet scenarios, the median accumulation is ${params.conditionalP50In !== null ? `${params.conditionalP50In.toFixed(2)}"` : "0.00\""} (upper-tail P90: ${params.conditionalP90In !== null ? `${params.conditionalP90In.toFixed(2)}"` : "—"}).`
        : "Waiting for multi-suite ensemble totals to separate coverage from conditional intensity.",
    whyItMatters:
      "A 30% chance of 0.04\" drizzle is a completely different decision from a 30% chance of a 0.75\" storm track grazing your city. Separating probability from conditional intensity tells you whether to ignore a sprinkle or keep a raincoat handy.",
    reference:
      "NWS PoP = C × A (Confidence that precip occurs somewhere in the area × Areal coverage). Ensemble conditional quantiles isolate tail risk hidden by unconditional averages (Joslyn & Savelli, Weather, Climate, and Society).",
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
        ? `${params.dewpointF}°F dew point · ${params.comfortLabel}`
        : params.comfortLabel,
    whatItIs:
      "Dew point is the temperature to which air must cool to reach saturation. Unlike relative humidity (which swings wildly as temperature rises and falls), dew point directly measures the actual amount of water vapor in the air.",
    howTodayReads:
      params.dewpointF !== null
        ? `At ${params.dewpointF}°F, the air mass registers as “${params.comfortLabel}.” Below 55°F feels crisp; 60–65°F turns noticeably sticky; above 70°F feels oppressive.`
        : "Waiting on live METAR or hourly dew point observations.",
    whyItMatters:
      "90% relative humidity on a 38°F morning feels crisp and chilly, while 55% relative humidity on a 92°F afternoon (dew point 73°F) feels miserable. Dew point gives you an honest, temperature-independent comfort scale.",
    reference:
      "NOAA National Weather Service Dew Point Comfort Scale & Magnus-Tetens vapor-pressure formulation.",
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
    title: "Reading Ensemble Fan Charts (P10 / P50 / P90)",
    category: "Uncertainty & Spread",
    tone: "violet",
    currentReading:
      params.p50 !== null
        ? `72h P10 ${params.p10 ?? "—"}" · P50 ${params.p50}" · P90 ${params.p90 ?? "—"}" (${params.totalMembers} members)`
        : `${params.totalMembers} ensemble members`,
    whatItIs:
      "Instead of trusting a single deterministic computer run, meteorological centers run 100+ slightly perturbed simulations (GEFS, ECMWF ENS, ICON-EPS) to map the cone of realistic outcomes.",
    howTodayReads:
      "P50 is the middle-of-the-road median, P10 represents the dry/bust lower bound (90% of members are wetter), and P90 represents the high-end boom scenario (10% of members exceed it).",
    whyItMatters:
      "A tight P10–P90 band means high predictability; a wide fan means the storm track or banding is still shifting and a single headline number would give false precision.",
    reference:
      "ECMWF Ensemble Prediction System (EPS) & NOAA Global Ensemble Forecast System (GEFS) quantile guidance.",
  };
}

export function buildModelConsensusExplainer(params: {
  readonly label: string;
  readonly detail: string;
}): MeteorologyExplainer {
  return {
    id: "model-consensus",
    title: "Multi-Model Guidance (NBM, HRRR, GFS, ECMWF, ICON)",
    category: "Numerical Weather Prediction",
    tone: "accent",
    currentReading: params.label,
    whatItIs:
      "Each weather model uses different physics, horizontal resolution, and data assimilation. HRRR (3 km) excels at 0–18h thunderstorm & band placement; ECMWF IFS and ICON excel at 2–7 day synoptic storm tracks; NBM statistically blends dozens of models.",
    howTodayReads: params.detail,
    whyItMatters:
      "When independent global and high-resolution models converge, confidence is genuinely high. When HRRR or ECMWF diverges from GFS, you can see the exact fork in the road before consumer apps abruptly flip.",
    reference:
      "NOAA National Blend of Models (NBM v4.2), High-Resolution Rapid Refresh (HRRR), GFS, ECMWF IFS 0.25°, and DWD ICON.",
  };
}

export function buildThermalSlrExplainer(params: {
  readonly pTypeLabel: string;
  readonly slr: number | null;
}): MeteorologyExplainer {
  return {
    id: "thermal-slr",
    title: "850 hPa Thermal Profile & Snow-to-Liquid Ratio",
    category: "Winter Meteorology",
    tone: "amber",
    currentReading:
      params.slr !== null
        ? `${params.pTypeLabel} · Implied ${params.slr}:1 SLR`
        : params.pTypeLabel,
    whatItIs:
      "Precipitation type depends on the vertical temperature column—not just surface temperature. The 850 hPa level (~5,000 ft aloft) reveals whether an elevated warm nose (> 0°C) will melt snow into rain, sleet, or freezing rain.",
    howTodayReads:
      "Comparing surface temperature against 850 hPa temperature highlights marginal rain/snow boundaries, black-ice refreeze risk after meltwater cools below 32°F, and whether snow will be heavy/wet (8:1) or dry/fluffy (15:1+).",
    whyItMatters:
      "The same 0.50\" of liquid QPF produces 3.5 inches of heavy slush at 7:1 SLR or 8 inches of fluffy powder at 16:1 SLR—and a 1°C warm nose aloft can turn a snowstorm into hazardous freezing rain.",
    reference:
      "Bourgouin (2000) precipitation-type energy-area method & Cobb/Waldstreicher snow-to-liquid ratio climatology.",
  };
}

export function buildAfdExplainer(nwsOffice: string): MeteorologyExplainer {
  return {
    id: "nws-afd",
    title: `NWS ${nwsOffice} Area Forecast Discussion`,
    category: "Human Forecaster Reasoning",
    tone: "sage",
    currentReading: `Direct text from WFO ${nwsOffice}`,
    whatItIs:
      "Several times a day, local National Weather Service meteorologists publish a plain-text Area Forecast Discussion (AFD) explaining why they chose specific temperatures, precip odds, and headlines—and which models they distrust.",
    howTodayReads:
      "Start with Key Messages for the 20-second executive summary, then jump to Short Term or Long Term when you want to read the local forecaster's exact reasoning.",
    whyItMatters:
      "Algorithms miss local lake/river microclimates, subtle frontal timing errors, and known model biases. The AFD is the highest-signal human commentary in US weather.",
    reference:
      "NOAA National Weather Service Weather Forecast Office (WFO) Technical Area Forecast Discussions via api.weather.gov.",
  };
}
