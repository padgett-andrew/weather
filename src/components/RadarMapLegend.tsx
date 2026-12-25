import { For, Show } from "solid-js";
import type { WinterMapApiResponse, WpcPointOdds, WpcStormDay } from "@/lib/types/dashboard";
import type { LocalStormReport } from "@/lib/types/weather";
import {
  formatLsrLocation,
  formatLsrMagnitude,
  formatLsrType,
} from "@/services/domain/convective-format";
import {
  formatWinterDayWindow,
  precipZoneDisplayLabel,
  type RadarMapMode,
  thresholdDisplayLabel,
  type WinterBandThreshold,
  type WinterBandView,
} from "./radar-winter-helpers";

type Swatch = readonly [label: string, swatchClass: string, optionalKind?: string];

interface LegendView {
  readonly ariaLabel: string;
  readonly swatches: readonly Swatch[];
  readonly trailing?: string | null;
  readonly areaSummary?: string | null;
  readonly note?: string | null;
}

const SWATCH_BORDER = "h-2.5 w-3.5 rounded-xs border";

const DBZ_SWATCHES: readonly Swatch[] = [
  ["Light", "h-2 w-3 rounded-xs bg-teal"],
  ["Mod", "h-2 w-3 rounded-xs bg-sage"],
  ["Heavy", "h-2 w-3 rounded-xs bg-amber"],
  ["Severe", "h-2 w-3 rounded-xs bg-rose"],
  ["Hail", "h-2 w-3 rounded-xs bg-violet"],
];

const SHAPE_SWATCHES: readonly Swatch[] = [
  ["Snow", `${SWATCH_BORDER} border-cerulean-bright bg-cerulean/55`],
  ["Heavy snow", `${SWATCH_BORDER} border-teal-bright bg-teal/70`, "heavySnow"],
  ["Rain/Snow Mix", `${SWATCH_BORDER} border-dashed border-amber-bright bg-amber/45`],
  [
    "Freezing rain",
    `${SWATCH_BORDER} border-dashed border-violet-bright bg-violet/60`,
    "freezingRain",
  ],
  ["Rain", `${SWATCH_BORDER} border-sage-bright bg-sage/45`],
  ["Front / Low", "h-2.5 w-2.5 rounded-full bg-rose"],
];

const SNOW_TIER_CLASSES = [
  `${SWATCH_BORDER} border-dashed border-teal-bright bg-teal/35`,
  `${SWATCH_BORDER} border-cerulean-bright bg-cerulean/55`,
  `${SWATCH_BORDER} border-violet-bright bg-violet/75`,
];

const ICE_TIER_CLASSES = [
  `${SWATCH_BORDER} border-dashed border-amber-bright bg-amber/35`,
  `${SWATCH_BORDER} border-terracotta-bright bg-terracotta/55`,
  `${SWATCH_BORDER} border-rose-bright bg-rose/75`,
];

function describePointOdds(
  odds: WpcPointOdds | undefined,
  threshold: WinterBandThreshold,
  day: WpcStormDay
): string | null {
  if (!odds) return null;
  if (threshold === "wso") {
    return odds.wsoPct !== null
      ? `${odds.wsoPct}% chance of ${thresholdDisplayLabel("wso")}`
      : null;
  }
  if (odds.activeDay !== null && odds.activeDay !== day) return null;
  const range = {
    snow4: odds.snow4PctRange,
    snow8: odds.snow8PctRange,
    snow12: odds.snow12PctRange,
    ice025: odds.ice025PctRange,
  }[threshold];
  return range ? `${range} chance of ${thresholdDisplayLabel(threshold)}` : null;
}

function buildBandsLegend(
  winterMap: WinterMapApiResponse | null,
  view: WinterBandView,
  timeZone: string
): LegendView {
  const hasGrid =
    view.showGrid && (winterMap?.regionalGrid ?? []).some((pt) => (pt.snow96hIn ?? 0) >= 0.5);
  const matchingBand =
    view.threshold === "wso"
      ? null
      : winterMap?.pwpfBands.find(
          (band) => band.threshold === view.threshold && band.day === view.day
        );
  const hasBands =
    view.threshold === "wso" ? (winterMap?.wsoBands.length ?? 0) > 0 : Boolean(matchingBand);
  const labels =
    view.threshold === "wso" ? ["10%", "30%", "50%+"] : ["10–39%", "40–69%", "70–100%"];
  const tierClasses = view.threshold === "ice025" ? ICE_TIER_CLASSES : SNOW_TIER_CLASSES;
  const swatches: Swatch[] = hasBands
    ? labels.map((label, idx) => [label, tierClasses[idx]!] as const)
    : [];
  if (hasGrid) swatches.push(["4-day totals", "h-2.5 w-2.5 rounded-full bg-cerulean"]);
  const dayText = matchingBand
    ? (formatWinterDayWindow(matchingBand.validStart, matchingBand.validEnd, timeZone) ??
      `Day ${view.day}`)
    : null;
  const trailing = !hasBands ? null : view.threshold === "wso" ? "Days 1–4" : dayText;
  const note =
    !hasBands && !hasGrid
      ? "No winter snowfall bands active across the region."
      : !hasBands
        ? `No ${thresholdDisplayLabel(view.threshold)} bands active; showing 4-day regional totals.`
        : null;
  return {
    ariaLabel: "Snowfall probability legend",
    swatches,
    trailing,
    areaSummary: describePointOdds(winterMap?.pointOdds, view.threshold, view.day),
    note,
  };
}

export function RadarMapLegend(props: {
  readonly mode: RadarMapMode;
  readonly hasRadarFrames: boolean;
  readonly winterMap: WinterMapApiResponse | null;
  readonly bandView: WinterBandView;
  readonly timeZone: string;
}) {
  const view = (): LegendView | null => {
    if (props.mode === "radar") {
      return props.hasRadarFrames
        ? { ariaLabel: "Radar reflectivity scale", swatches: DBZ_SWATCHES, trailing: "20–65+ dBZ" }
        : null;
    }
    if (props.mode === "bands") {
      return buildBandsLegend(props.winterMap, props.bandView, props.timeZone);
    }
    const winterMap = props.winterMap;
    const hasFeatures = Boolean(
      winterMap &&
        (winterMap.chartPrecip.length ||
          winterMap.chartFronts.length ||
          winterMap.chartCenters.length)
    );
    const activeKinds = new Set((winterMap?.chartPrecip ?? []).map((zone) => zone.kind));
    const pointType = winterMap?.pointOdds.precipTypeAtPoint;
    return {
      ariaLabel: "Storm shape legend",
      swatches: hasFeatures
        ? SHAPE_SWATCHES.filter((swatch) => !swatch[2] || activeKinds.has(swatch[2] as never))
        : [],
      areaSummary: pointType ? precipZoneDisplayLabel(pointType) : null,
      note: hasFeatures ? null : "No forecast storm fronts or winter zones active in the region.",
    };
  };

  return (
    <Show when={view()}>
      {(legend) => (
        <div aria-label={legend().ariaLabel} class="space-y-1.5 text-xs text-muted">
          <Show when={legend().swatches.length > 0}>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <For each={legend().swatches}>
                  {([label, swatchClass]) => (
                    <span class="inline-flex items-center gap-1.5">
                      <span class={swatchClass} aria-hidden="true" />
                      <span>{label}</span>
                    </span>
                  )}
                </For>
              </div>
              <Show when={legend().trailing}>
                {(trailing) => <span class="num text-[11px] text-muted">{trailing()}</span>}
              </Show>
            </div>
          </Show>
          <Show when={legend().areaSummary}>
            {(summary) => (
              <p class="text-text-secondary">
                Your area: <strong class="num font-semibold text-text">{summary()}</strong>
              </p>
            )}
          </Show>
          <Show when={legend().note}>{(note) => <p>{note()}</p>}</Show>
        </div>
      )}
    </Show>
  );
}

function formatLsrTime(iso: string | null, timeZone: string): string {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(ms)) return iso ?? "";
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    }).format(new Date(ms));
  } catch {
    return iso ?? "";
  }
}

export function StormReportsList(props: {
  readonly reports: readonly LocalStormReport[];
  readonly timeZone: string;
}) {
  return (
    <div class="border-t border-border/60 pt-4">
      <div class="text-xs font-medium text-muted">Storm reports · Last 24h</div>
      <ul
        tabindex={0}
        aria-label="Storm reports from the last 24 hours"
        class="mt-2 max-h-40 divide-y divide-border/50 overflow-y-auto text-xs text-text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        <For each={props.reports.slice(0, 8)}>
          {(report) => (
            <li class="flex items-baseline justify-between gap-2 py-2">
              <span class="truncate">
                <strong class="text-amber-bright">{formatLsrType(report.type)}</strong>
                {report.magnitude ? ` (${formatLsrMagnitude(report.magnitude)})` : ""} ·{" "}
                {formatLsrLocation(report.location)}
              </span>
              <span class="num shrink-0 text-[11px] text-muted">
                {formatLsrTime(report.validAt, props.timeZone)}
              </span>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}
