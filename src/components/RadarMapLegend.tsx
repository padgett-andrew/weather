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
} from "./radar-winter-layers";

type Swatch = readonly [label: string, cls: string, opt?: string];
interface LegendView {
  readonly aria: string;
  readonly swatches: readonly Swatch[];
  readonly trailing?: string | null;
  readonly area?: string | null;
  readonly note?: string | null;
}

const B = "h-2.5 w-3.5 rounded-xs border";
const DBZ: readonly Swatch[] = [
  ["Light", "h-2 w-3 rounded-xs bg-teal"],
  ["Mod", "h-2 w-3 rounded-xs bg-sage"],
  ["Heavy", "h-2 w-3 rounded-xs bg-amber"],
  ["Severe", "h-2 w-3 rounded-xs bg-rose"],
  ["Hail", "h-2 w-3 rounded-xs bg-violet"],
];
const SHAPE: readonly Swatch[] = [
  ["Snow", `${B} border-cerulean-bright bg-cerulean/55`],
  ["Heavy snow", `${B} border-teal-bright bg-teal/70`, "heavySnow"],
  ["Rain/Snow Mix", `${B} border-dashed border-amber-bright bg-amber/45`],
  ["Freezing rain", `${B} border-dashed border-violet-bright bg-violet/60`, "freezingRain"],
  ["Rain", `${B} border-sage-bright bg-sage/45`],
  ["Front / Low", "h-2.5 w-2.5 rounded-full bg-rose"],
];
const SNOW_CLS = [
  `${B} border-dashed border-teal-bright bg-teal/35`,
  `${B} border-cerulean-bright bg-cerulean/55`,
  `${B} border-violet-bright bg-violet/75`,
];
const ICE_CLS = [
  `${B} border-dashed border-amber-bright bg-amber/35`,
  `${B} border-terracotta-bright bg-terracotta/55`,
  `${B} border-rose-bright bg-rose/75`,
];

function pointOdds(
  o: WpcPointOdds | undefined,
  th: WinterBandThreshold,
  day: WpcStormDay
): string | null {
  if (!o) return null;
  if (th === "wso") {
    return o.wsoPct !== null ? `${o.wsoPct}% chance of ${thresholdDisplayLabel("wso")}` : null;
  }
  if (o.activeDay !== null && o.activeDay !== day) return null;
  const r = {
    snow4: o.snow4PctRange,
    snow8: o.snow8PctRange,
    snow12: o.snow12PctRange,
    ice025: o.ice025PctRange,
  }[th];
  return r ? `${r} chance of ${thresholdDisplayLabel(th)}` : null;
}

function buildBands(wm: WinterMapApiResponse | null, v: WinterBandView, tz: string): LegendView {
  const hasGrid = v.showGrid && (wm?.regionalGrid ?? []).some((p) => (p.snow96hIn ?? 0) >= 0.5);
  const hit =
    v.threshold === "wso"
      ? null
      : wm?.pwpfBands.find((b) => b.threshold === v.threshold && b.day === v.day);
  const has = v.threshold === "wso" ? (wm?.wsoBands.length ?? 0) > 0 : Boolean(hit);
  const labels = v.threshold === "wso" ? ["10%", "30%", "50%+"] : ["10–39%", "40–69%", "70–100%"];
  const cls = v.threshold === "ice025" ? ICE_CLS : SNOW_CLS;
  const swatches: Swatch[] = has ? labels.map((l, i) => [l, cls[i]!] as const) : [];
  if (hasGrid) swatches.push(["4-day totals", "h-2.5 w-2.5 rounded-full bg-cerulean"]);
  const dayTxt = hit
    ? (formatWinterDayWindow(hit.validStart, hit.validEnd, tz) ?? `Day ${v.day}`)
    : null;
  const trailing = !has ? null : v.threshold === "wso" ? "Days 1–4" : dayTxt;
  const note =
    !has && !hasGrid
      ? "No winter snowfall bands active across the region."
      : !has
        ? `No ${thresholdDisplayLabel(v.threshold)} bands active; showing 4-day regional totals.`
        : null;
  return {
    aria: "Snowfall probability legend",
    swatches,
    trailing,
    area: pointOdds(wm?.pointOdds, v.threshold, v.day),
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
        ? { aria: "Radar reflectivity scale", swatches: DBZ, trailing: "20–65+ dBZ" }
        : null;
    }
    if (props.mode === "bands") return buildBands(props.winterMap, props.bandView, props.timeZone);
    const wm = props.winterMap;
    const has = Boolean(
      wm && (wm.chartPrecip.length || wm.chartFronts.length || wm.chartCenters.length)
    );
    const kinds = new Set((wm?.chartPrecip ?? []).map((z) => z.kind));
    const pt = wm?.pointOdds.precipTypeAtPoint;
    return {
      aria: "Storm shape legend",
      swatches: has ? SHAPE.filter((s) => !s[2] || kinds.has(s[2] as never)) : [],
      area: pt ? precipZoneDisplayLabel(pt) : null,
      note: has ? null : "No forecast storm fronts or winter zones active in the region.",
    };
  };

  return (
    <Show when={view()}>
      {(st) => (
        <div aria-label={st().aria} class="space-y-1.5 text-xs text-muted">
          <Show when={st().swatches.length > 0}>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <For each={st().swatches}>
                  {([label, cls]) => (
                    <span class="inline-flex items-center gap-1.5">
                      <span class={cls} aria-hidden="true" />
                      <span>{label}</span>
                    </span>
                  )}
                </For>
              </div>
              <Show when={st().trailing}>
                {(t) => <span class="num text-[11px] text-muted">{t()}</span>}
              </Show>
            </div>
          </Show>
          <Show when={st().area}>
            {(a) => (
              <p class="text-text-secondary">
                Your area: <strong class="num font-semibold text-text">{a()}</strong>
              </p>
            )}
          </Show>
          <Show when={st().note}>{(n) => <p>{n()}</p>}</Show>
        </div>
      )}
    </Show>
  );
}

function fmtLsrTime(iso: string | null, timeZone: string): string {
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
      <ul class="mt-2 max-h-40 divide-y divide-border/50 overflow-y-auto text-xs text-text-secondary">
        <For each={props.reports.slice(0, 8)}>
          {(r) => (
            <li class="flex items-baseline justify-between gap-2 py-2">
              <span class="truncate">
                <strong class="text-amber-bright">{formatLsrType(r.type)}</strong>
                {r.magnitude ? ` (${formatLsrMagnitude(r.magnitude)})` : ""} ·{" "}
                {formatLsrLocation(r.location)}
              </span>
              <span class="num shrink-0 text-[11px] text-muted">
                {fmtLsrTime(r.validAt, props.timeZone)}
              </span>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}
