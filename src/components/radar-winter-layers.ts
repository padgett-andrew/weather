import type { ResolvedTheme } from "@apadgett/design/solid";
import { SANCTUARY_TOKENS } from "@apadgett/design/tokens";
import L from "leaflet";
import type {
  RegionalSnowPoint,
  WinterGeoJsonGeometry,
  WinterMapApiResponse,
  WinterPrecipZoneKind,
  WpcChartCenterFeature,
  WpcChartFrontFeature,
  WpcStormDay,
} from "@/lib/types/dashboard";

export type RadarMapMode = "radar" | "bands" | "shape";
export type WinterBandThreshold = "snow4" | "snow8" | "snow12" | "ice025" | "wso";
export interface WinterBandView {
  readonly threshold: WinterBandThreshold;
  readonly day: WpcStormDay;
  readonly showGrid: boolean;
}
type TextTooltipFn = (text: string) => HTMLElement;
type MineralKey = keyof typeof SANCTUARY_TOKENS.dark.minerals;

const THRESHOLD_LABELS: Record<WinterBandThreshold, string> = {
  snow4: '4"+ snow',
  snow8: '8"+ snow',
  snow12: '12"+ snow',
  ice025: '0.25"+ ice',
  wso: "warning-level winter storm",
};
const PRECIP_META: Record<
  WinterPrecipZoneKind,
  readonly [number, string, MineralKey, number, number, number, string?]
> = {
  rain: [1, "Rain zone", "sage", 1.5, 0.18, 0.16],
  snow: [2, "Snow zone", "cerulean", 1.75, 0.24, 0.22],
  mix: [3, "Rain / snow transition zone", "amber", 2, 0.24, 0.22, "6 4"],
  freezingRain: [4, "Freezing rain / ice zone", "violet", 2.25, 0.3, 0.26, "4 3"],
  heavySnow: [5, "Heavy snow band", "teal", 2.25, 0.36, 0.32],
};
const FRONT_SPECS: Record<
  WpcChartFrontFeature["kind"],
  readonly [MineralKey | null, number, number, string, string?]
> = {
  cold: ["blue", 2.75, 0.95, "Cold front"],
  warm: ["rose", 2.75, 0.95, "Warm front"],
  occluded: ["violet", 2.75, 0.95, "Occluded front"],
  stationary: ["amber", 2.5, 0.92, "Stationary front", "8 5"],
  trough: [null, 2, 0.85, "Surface trough", "4 5"],
};

export const thresholdDisplayLabel = (t: WinterBandThreshold): string => THRESHOLD_LABELS[t];
export const precipZoneDisplayLabel = (k: WinterPrecipZoneKind): string => PRECIP_META[k][1];

function parseNoaaMs(raw: string | null): number | null {
  const s = raw?.trim();
  if (!s) return null;
  const iso =
    /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(s) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)
      ? `${s.replace(/\s+/, "T")}Z`
      : s;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function fmtWeekday(ms: number | null, timeZone: string): string | null {
  if (ms === null) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone }).format(new Date(ms));
  } catch {
    return null;
  }
}

export function formatWinterDayWindow(
  isoStart: string | null,
  isoEnd: string | null,
  timeZone: string
): string | null {
  const s = parseNoaaMs(isoStart);
  const e = parseNoaaMs(isoEnd);
  return fmtWeekday(s !== null && e !== null ? Math.round((s + e) / 2) : (s ?? e), timeZone);
}

export function pickDefaultBandThreshold(wm: WinterMapApiResponse): WinterBandThreshold {
  if (wm.pwpfBands.some((b) => b.threshold === "snow4")) return "snow4";
  if (wm.pwpfBands.some((b) => b.threshold === "ice025")) return "ice025";
  return wm.wsoBands.length > 0 ? "wso" : "snow4";
}

export function getAvailablePwpfDays(
  wm: WinterMapApiResponse | null,
  threshold: WinterBandThreshold
): readonly WpcStormDay[] {
  if (!wm || threshold === "wso") return [];
  const seen = new Set(wm.pwpfBands.filter((b) => b.threshold === threshold).map((b) => b.day));
  return ([1, 2, 3] as const).filter((d) => seen.has(d));
}

export function resolveEffectiveDay(
  wm: WinterMapApiResponse | null,
  days: readonly WpcStormDay[],
  selected: WpcStormDay
): WpcStormDay {
  if (days.includes(selected)) return selected;
  const active = wm?.activePwpfDay;
  return active && days.includes(active) ? active : (days[0] ?? active ?? 1);
}

function bandStyle(
  risk: 1 | 2 | 3,
  ice: boolean,
  res: ResolvedTheme,
  boost = false
): L.PathOptions {
  const m = SANCTUARY_TOKENS[res].minerals;
  const i = risk - 1;
  const t = (ice ? [m.amber, m.terracotta, m.rose] : [m.teal, m.cerulean, m.violet])[i]!;
  const fill = (res === "dark" ? [0.16, 0.28, 0.42] : [0.15, 0.26, 0.38])[i]!;
  return {
    color: t.bright,
    fillColor: t.base,
    weight: [1.5, 2, 2.75][i],
    dashArray: risk === 1 ? "5 4" : undefined,
    opacity: [0.8, 0.92, 1][i],
    fillOpacity: boost ? fill + 0.06 : fill,
  };
}

function addGeo(
  group: L.LayerGroup,
  geometry: WinterGeoJsonGeometry,
  style: L.PathOptions,
  tip: string,
  tipFn: TextTooltipFn
): void {
  try {
    L.geoJSON(geometry as unknown as GeoJSON.GeoJsonObject, { style })
      .bindTooltip(tipFn(tip), { sticky: true })
      .addTo(group);
  } catch {
    // Ignore malformed GeoJSON features from upstream feeds
  }
}

const fmtIn = (v: number): string => (v >= 10 ? v.toFixed(0) : v.toFixed(1).replace(/\.0$/, ""));

function regionalTip(pt: RegionalSnowPoint): string {
  const snow = fmtIn(pt.snow96hIn ?? 0);
  const pre = pt.label ? `${pt.label}: ` : "";
  if (pt.rain96hIn !== null && pt.rain96hIn >= 0.1) {
    return `${pre}${snow}" snow · ${fmtIn(pt.rain96hIn)}" rain expected over next 4 days`;
  }
  if (pt.precip96hIn !== null && pt.precip96hIn >= 0.05) {
    return `${pre}${snow}" snow (${fmtIn(pt.precip96hIn)}" liquid) expected over next 4 days`;
  }
  return `${pre}${snow}" snow expected over next 4 days`;
}

function addRegionalSnow(
  group: L.LayerGroup,
  pts: readonly RegionalSnowPoint[],
  res: ResolvedTheme,
  tipFn: TextTooltipFn
): void {
  const m = SANCTUARY_TOKENS[res].minerals;
  for (const pt of pts) {
    if (pt.snow96hIn === null || pt.snow96hIn < 0.5) continue;
    const t = pt.snow96hIn >= 8 ? m.violet : pt.snow96hIn >= 4 ? m.cerulean : m.teal;
    const radius = pt.snow96hIn >= 8 ? 8 : pt.snow96hIn >= 4 ? 6.5 : 5;
    L.circleMarker([pt.lat, pt.lon], {
      radius,
      color: t.bright,
      fillColor: t.base,
      fillOpacity: 0.85,
      weight: 1.5,
    })
      .bindTooltip(tipFn(regionalTip(pt)), { direction: "top" })
      .addTo(group);
  }
}

function addBands(
  group: L.LayerGroup,
  wm: WinterMapApiResponse,
  view: WinterBandView,
  tz: string,
  res: ResolvedTheme,
  tipFn: TextTooltipFn
): void {
  if (view.threshold === "wso") {
    for (const b of [...wm.wsoBands].sort((a, b) => a.probPct - b.probPct)) {
      const risk: 1 | 2 | 3 = b.probPct >= 50 ? 3 : b.probPct >= 30 ? 2 : 1;
      const day = fmtWeekday(parseNoaaMs(b.validTime), tz);
      const tip = `${b.probPct}% chance of ${thresholdDisplayLabel("wso")}${day ? ` · through ${day}` : ""}`;
      addGeo(group, b.geometry, bandStyle(risk, false, res, b.probPct >= 70), tip, tipFn);
    }
    return;
  }
  const thLabel = thresholdDisplayLabel(view.threshold);
  for (const b of wm.pwpfBands
    .filter((x) => x.threshold === view.threshold && x.day === view.day)
    .sort((a, b) => a.riskLevel - b.riskLevel)) {
    const d = formatWinterDayWindow(b.validStart, b.validEnd, tz);
    addGeo(
      group,
      b.geometry,
      bandStyle(b.riskLevel, view.threshold === "ice025", res),
      `${b.probRangeText} chance of ${thLabel}${d ? ` · ${d}` : ""}`,
      tipFn
    );
  }
}

export function renderProbabilisticBandsLayer(opts: {
  readonly winterMap: WinterMapApiResponse | null;
  readonly view: WinterBandView;
  readonly timeZone: string;
  readonly resolved: ResolvedTheme;
  readonly textTooltip: TextTooltipFn;
}): L.LayerGroup {
  const group = L.layerGroup();
  if (!opts.winterMap) return group;
  addBands(group, opts.winterMap, opts.view, opts.timeZone, opts.resolved, opts.textTooltip);
  if (opts.view.showGrid)
    addRegionalSnow(group, opts.winterMap.regionalGrid, opts.resolved, opts.textTooltip);
  return group;
}

function addCenter(
  group: L.LayerGroup,
  c: WpcChartCenterFeature,
  res: ResolvedTheme,
  tipFn: TextTooltipFn
): void {
  const pal = SANCTUARY_TOKENS[res];
  const isLow = c.kind === "low";
  const t = isLow ? pal.minerals.rose : pal.minerals.cerulean;
  const base = isLow ? "Low pressure center" : "High pressure center";
  const tip = c.pressureHpa !== null ? `${base} (${c.pressureHpa} hPa)` : base;
  L.circleMarker([c.lat, c.lon], {
    radius: isLow ? 8 : 7,
    color: t.bright,
    fillColor: isLow ? t.base : pal.surfaces.surfaceElevated,
    fillOpacity: 0.92,
    weight: 2,
  })
    .bindTooltip(tipFn(tip), { direction: "top" })
    .addTo(group);
}

export function renderStormShapeLayer(opts: {
  readonly winterMap: WinterMapApiResponse | null;
  readonly resolved: ResolvedTheme;
  readonly textTooltip: TextTooltipFn;
}): L.LayerGroup {
  const group = L.layerGroup();
  const wm = opts.winterMap;
  if (!wm) return group;
  const pal = SANCTUARY_TOKENS[opts.resolved];
  const dark = opts.resolved === "dark";
  for (const z of [...wm.chartPrecip].sort(
    (a, b) => PRECIP_META[a.kind][0] - PRECIP_META[b.kind][0]
  )) {
    const [, label, mk, weight, opD, opL, dashArray] = PRECIP_META[z.kind];
    const t = pal.minerals[mk];
    addGeo(
      group,
      z.geometry,
      { color: t.bright, fillColor: t.base, weight, dashArray, fillOpacity: dark ? opD : opL },
      label,
      opts.textTooltip
    );
  }
  for (const f of wm.chartFronts) {
    const [mk, weight, opacity, label, dashArray] = FRONT_SPECS[f.kind];
    const color = mk ? pal.minerals[mk].bright : pal.text.textSecondary;
    addGeo(group, f.geometry, { color, weight, opacity, dashArray }, label, opts.textTooltip);
  }
  for (const c of wm.chartCenters) addCenter(group, c, opts.resolved, opts.textTooltip);
  return group;
}
