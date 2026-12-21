import type { SemanticTone, SnowExceedanceOdds } from "@/lib/types/weather";

interface ExplainerSection {
  readonly heading: string;
  readonly body: string;
}

export interface MeteorologyExplainer {
  readonly id: string;
  readonly title: string;
  readonly tone: SemanticTone;
  readonly currentReading?: string;
  readonly sections: readonly ExplainerSection[];
}

function formatConditionalRange(p50: number | null, p90: number | null): string | null {
  if (p50 === null || p50 < 0.01) return null;
  if (p90 !== null && p90 >= p50 + 0.08) {
    return `${p50.toFixed(2)}"–${p90.toFixed(2)}" if wet`;
  }
  return `${p50.toFixed(2)}" if wet`;
}

function formatConditionalSnowRange(p50: number | null, p90: number | null): string | null {
  if (p50 === null || p50 < 0.3) return null;
  if (p90 !== null && p90 >= p50 + 0.5) {
    return `${p50.toFixed(1)}"–${p90.toFixed(1)}" snow if it hits`;
  }
  return `${p50.toFixed(1)}" snow if it hits`;
}

function summarizePopToday(
  agreementPct: number | null,
  conditionalP50In: number | null,
  snowLikely?: boolean
): string {
  if (agreementPct === null) return "Waiting for ensemble totals.";
  if (agreementPct < 15) {
    return "Nearly every model run stays dry over the next 24 hours.";
  }
  const wetP50 = conditionalP50In ?? 0;
  if (agreementPct < 50 && wetP50 >= 0.25) {
    return snowLikely
      ? "Fewer than half of model runs hit the area, but snowier tracks bring meaningful accumulation — storm track is the hinge."
      : "Fewer than half of model runs hit the area, but the wetter runs bring meaningful totals — storm track is the hinge.";
  }
  if (agreementPct < 50) {
    return "Only a minority of runs bring precipitation, and even those stay light.";
  }
  if (wetP50 >= 0.35) {
    return snowLikely
      ? "Most model runs agree on measurable snowfall with solid accumulation."
      : "Most model runs agree on measurable precipitation with solid totals.";
  }
  return "Most model runs bring precipitation, though totals stay modest.";
}

export function buildPopRealityExplainer(params: {
  readonly agreementPct: number | null;
  readonly wetMembers: number;
  readonly validMembers: number;
  readonly conditionalP50In: number | null;
  readonly conditionalP90In: number | null;
  readonly snowLikely?: boolean;
  readonly conditionalSnowP50In?: number | null;
  readonly conditionalSnowP90In?: number | null;
}): MeteorologyExplainer {
  const snowRange = params.snowLikely
    ? formatConditionalSnowRange(
        params.conditionalSnowP50In ?? null,
        params.conditionalSnowP90In ?? null
      )
    : null;
  const condRange =
    snowRange ?? formatConditionalRange(params.conditionalP50In, params.conditionalP90In);

  const reading =
    params.agreementPct !== null
      ? `${params.agreementPct}% wet (${params.wetMembers}/${params.validMembers} runs)${condRange ? ` · ${condRange}` : ""}`
      : undefined;

  return {
    id: "pop-reality",
    title: params.snowLikely ? "Snow Chance vs. Amount" : "Rain Chance vs. Intensity",
    tone: "accent",
    currentReading: reading,
    sections: [
      {
        heading: "Today",
        body: summarizePopToday(params.agreementPct, params.conditionalP50In, params.snowLikely),
      },
      {
        heading: "How it works",
        body: "Standard forecasts fold two questions into one percentage: whether precipitation reaches you, and how hard it falls. Separating model agreement from wet-run totals shows whether 30% means passing flurries or a grazing storm.",
      },
    ],
  };
}

export function buildDewPointExplainer(params: {
  readonly dewpointF: number | null;
  readonly comfortLabel: string;
}): MeteorologyExplainer {
  return {
    id: "dew-point",
    title: "Dew Point",
    tone: "teal",
    currentReading:
      params.dewpointF !== null
        ? `${params.dewpointF}°${params.comfortLabel ? ` · ${params.comfortLabel}` : ""}`
        : undefined,
    sections: [
      {
        heading: "Comfort scale",
        body: "Below 55° feels crisp, 60°–65° feels humid, and 70° or above feels oppressive.",
      },
      {
        heading: "Why dew point beats humidity",
        body: "Relative humidity swings with air temperature, so 90% humidity at 38° feels chilly while 55% at 92° feels sticky. Dew point measures actual moisture in the air directly.",
      },
    ],
  };
}

function formatExplainerInches(v: number | null): string {
  return v === null ? "—" : `${v}"`;
}

function buildExceedanceSection(
  ex: SnowExceedanceOdds | null | undefined
): ExplainerSection | null {
  if (!ex || ex.ge1Pct <= 0) return null;
  const lines = [
    `1"+ snow: ${ex.ge1Pct}%`,
    `2"+ snow: ${ex.ge2Pct}%`,
    `4"+ snow: ${ex.ge4Pct}%`,
    ...(ex.ge6Pct > 0 ? [`6"+ snow: ${ex.ge6Pct}%`] : []),
    ...(ex.ge8Pct > 0 ? [`8"+ snow: ${ex.ge8Pct}%`] : []),
    ...(ex.ge12Pct > 0 ? [`12"+ snow: ${ex.ge12Pct}%`] : []),
  ];
  return {
    heading: "Threshold odds",
    body: lines.join(" · "),
  };
}

export function buildEnsembleSpreadExplainer(params: {
  readonly totalMembers: number;
  readonly p10: number | null;
  readonly p50: number | null;
  readonly p90: number | null;
  readonly mode?: "qpf" | "snow";
  readonly horizonHours?: number;
  readonly snowExceedance?: SnowExceedanceOdds | null;
}): MeteorologyExplainer {
  const hours = params.horizonHours ?? 72;
  const isSnow = params.mode === "snow";
  const isDry = params.p90 === 0 && (params.p50 === null || params.p50 === 0);
  const currentReading = isDry
    ? isSnow
      ? `No accumulating snow next ${hours}h`
      : `Dry next ${hours}h`
    : params.p50 !== null
      ? `${hours}h${isSnow ? " Snow" : ""} Low ${formatExplainerInches(params.p10)} · Median ${formatExplainerInches(params.p50)} · High ${formatExplainerInches(params.p90)}`
      : params.totalMembers > 0
        ? `${params.totalMembers} ensemble runs`
        : undefined;

  const exceedanceSection = isSnow ? buildExceedanceSection(params.snowExceedance) : null;

  return {
    id: "ensemble-spread",
    title: isSnow ? "Snowfall Spread" : "Ensemble Spread",
    tone: "violet",
    currentReading,
    sections: [
      ...(exceedanceSection ? [exceedanceSection] : []),
      {
        heading: "Reading the band",
        body: isSnow
          ? "Median is the middle snowfall outcome across GEFS, ECMWF, and ICON runs. Low marks the lighter-end scenario and High marks the heavier-end storm track."
          : "Median (P50) is the middle outcome across 100+ GEFS, ECMWF, and ICON runs. Low (P10) marks the drier end and High (P90) the wetter end.",
      },
      {
        heading: "Spread means uncertainty",
        body: "A narrow band signals high confidence. A wide spread means storm track or intensity is still shifting.",
      },
    ],
  };
}

export function buildModelConsensusExplainer(params: {
  readonly label: string;
  readonly detail: string;
}): MeteorologyExplainer {
  return {
    id: "model-consensus",
    title: "Model Agreement",
    tone: "accent",
    currentReading: params.label && params.label !== "—" ? params.label : undefined,
    sections: [
      { heading: "Today", body: params.detail },
      {
        heading: "How the models differ",
        body: "HRRR (3 km) leads on short-range storm placement, ECMWF and ICON excel at 2–7 day storm tracks, and NBM blends dozens of models statistically. Convergence across independent models builds confidence.",
      },
    ],
  };
}

export const PTYPE_META: Record<string, { readonly label: string; readonly tone: SemanticTone }> = {
  "all-snow": { label: "All Snow", tone: "teal" },
  "mixed-rain-snow": { label: "Rain / Snow Mix", tone: "amber" },
  "freezing-rain-risk": { label: "Freezing Rain", tone: "rose" },
  "all-rain": { label: "All Rain", tone: "accent" },
  dry: { label: "Dry", tone: "neutral" },
  unknown: { label: "Unavailable", tone: "neutral" },
};

export function buildThermalSlrExplainer(params: {
  readonly pTypeLabel: string;
  readonly slr: number | null;
}): MeteorologyExplainer {
  const displayLabel = PTYPE_META[params.pTypeLabel]?.label ?? params.pTypeLabel;
  return {
    id: "thermal-slr",
    title: "Thermal Profile",
    tone: "amber",
    currentReading:
      displayLabel !== "Unavailable"
        ? params.slr !== null
          ? `${displayLabel} · ${params.slr}:1 ratio`
          : displayLabel
        : undefined,
    sections: [
      {
        heading: "Temperatures aloft",
        body: "Precipitation type depends on the full vertical column, not just surface temperature. A warm layer near 850 hPa (~5,000 ft) above 32° can melt snow into sleet or freezing rain.",
      },
      {
        heading: "Snow ratio",
        body: 'The same 0.50" of liquid yields about 4" of heavy slush at an 8:1 ratio or 8" of fluffy powder at 16:1.',
      },
    ],
  };
}

export function buildAfdExplainer(nwsOffice: string): MeteorologyExplainer {
  const office = nwsOffice.trim();
  return {
    id: "nws-afd",
    title: office ? `NWS ${office} Discussion` : "NWS Discussion",
    tone: "sage",
    sections: [
      {
        heading: "What it is",
        body: "Local National Weather Service meteorologists publish this briefing several times a day to explain their forecast choices, timing caveats, and which models they trust.",
      },
      {
        heading: "Where to start",
        body: "Read Key Messages for the quick summary, then open Short Term or Long Term for the forecaster’s full reasoning.",
      },
    ],
  };
}
