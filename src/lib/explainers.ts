import type { SemanticTone } from "@/components/ui/Primitives";

export interface ExplainerSection {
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

export function buildPopRealityExplainer(params: {
  readonly agreementPct: number | null;
  readonly wetMembers: number;
  readonly validMembers: number;
  readonly conditionalP50In: number | null;
  readonly conditionalP90In: number | null;
}): MeteorologyExplainer {
  const condRange =
    params.conditionalP50In !== null && params.conditionalP50In >= 0.01
      ? params.conditionalP90In !== null && params.conditionalP90In >= params.conditionalP50In + 0.08
        ? `${params.conditionalP50In.toFixed(2)}"–${params.conditionalP90In.toFixed(2)}" if wet`
        : `${params.conditionalP50In.toFixed(2)}" if wet`
      : null;

  const reading =
    params.agreementPct !== null
      ? `${params.agreementPct}% wet (${params.wetMembers}/${params.validMembers} runs)${condRange ? ` · ${condRange}` : ""}`
      : undefined;

  let today = "Waiting for ensemble totals.";
  if (params.agreementPct !== null) {
    if (params.agreementPct < 15) {
      today = "Nearly every model run stays dry over the next 24 hours.";
    } else if (params.agreementPct < 50 && (params.conditionalP50In ?? 0) >= 0.25) {
      today =
        "Fewer than half of model runs hit the area, but the wetter runs bring meaningful totals — storm track is the hinge.";
    } else if (params.agreementPct < 50) {
      today = "Only a minority of runs bring precipitation, and even those stay light.";
    } else if ((params.conditionalP50In ?? 0) >= 0.35) {
      today = "Most model runs agree on measurable precipitation with solid totals.";
    } else {
      today = "Most model runs bring precipitation, though totals stay modest.";
    }
  }

  return {
    id: "pop-reality",
    title: "Rain Chance vs. Intensity",
    tone: "accent",
    currentReading: reading,
    sections: [
      { heading: "Today", body: today },
      {
        heading: "How it works",
        body: "Standard forecasts fold two questions into one percentage: whether precipitation reaches you, and how hard it falls. Separating model agreement from wet-run totals shows whether 30% means passing drizzle or a grazing storm.",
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

export function buildEnsembleSpreadExplainer(params: {
  readonly totalMembers: number;
  readonly p10: number | null;
  readonly p50: number | null;
  readonly p90: number | null;
}): MeteorologyExplainer {
  return {
    id: "ensemble-spread",
    title: "Ensemble Spread",
    tone: "violet",
    currentReading:
      params.p50 !== null
        ? `72h P10 ${params.p10 ?? "—"}" · Median ${params.p50}" · P90 ${params.p90 ?? "—"}"`
        : params.totalMembers > 0
          ? `${params.totalMembers} ensemble runs`
          : undefined,
    sections: [
      {
        heading: "Reading the band",
        body: "Median (P50) is the middle outcome across 100+ perturbed GEFS, ECMWF, and ICON runs. P10 marks the drier lower bound and P90 the wetter upper tail.",
      },
      {
        heading: "Spread means uncertainty",
        body: "A narrow P10–P90 band signals high confidence. A wide fan means storm track or banding is still shifting.",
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

const PTYPE_DISPLAY: Record<string, string> = {
  "all-snow": "All Snow",
  "mixed-rain-snow": "Rain / Snow Mix",
  "freezing-rain-risk": "Freezing Rain",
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
        body: "The same 0.50\" of liquid yields about 4\" of heavy slush at an 8:1 ratio or 8\" of fluffy powder at 16:1.",
      },
    ],
  };
}

export function buildAfdExplainer(nwsOffice: string): MeteorologyExplainer {
  return {
    id: "nws-afd",
    title: `NWS ${nwsOffice} Discussion`,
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
