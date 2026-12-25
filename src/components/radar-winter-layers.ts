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
} from "@/lib/types/dashboard";
import {
  formatWeekday,
  formatWinterDayWindow,
  parseNoaaMs,
  precipZoneDisplayLabel,
  thresholdDisplayLabel,
  type WinterBandView,
} from "./radar-winter-helpers";

type TextTooltipFn = (text: string) => HTMLElement;
type MineralKey = keyof typeof SANCTUARY_TOKENS.dark.minerals;

interface PrecipZoneStyleSpec {
  readonly order: number;
  readonly mineral: MineralKey;
  readonly weight: number;
  readonly darkOpacity: number;
  readonly lightOpacity: number;
  readonly dashArray?: string;
}

const PRECIP_ZONE_SPECS: Record<WinterPrecipZoneKind, PrecipZoneStyleSpec> = {
  rain: { order: 1, mineral: "sage", weight: 1.5, darkOpacity: 0.18, lightOpacity: 0.16 },
  snow: { order: 2, mineral: "cerulean", weight: 1.75, darkOpacity: 0.24, lightOpacity: 0.22 },
  mix: {
    order: 3,
    mineral: "amber",
    weight: 2,
    darkOpacity: 0.24,
    lightOpacity: 0.22,
    dashArray: "6 4",
  },
  freezingRain: {
    order: 4,
    mineral: "violet",
    weight: 2.25,
    darkOpacity: 0.3,
    lightOpacity: 0.26,
    dashArray: "4 3",
  },
  heavySnow: { order: 5, mineral: "teal", weight: 2.25, darkOpacity: 0.36, lightOpacity: 0.32 },
};

interface FrontStyleSpec {
  readonly mineral: MineralKey | null;
  readonly weight: number;
  readonly opacity: number;
  readonly label: string;
  readonly dashArray?: string;
}

const FRONT_SPECS: Record<WpcChartFrontFeature["kind"], FrontStyleSpec> = {
  cold: { mineral: "blue", weight: 2.75, opacity: 0.95, label: "Cold front" },
  warm: { mineral: "rose", weight: 2.75, opacity: 0.95, label: "Warm front" },
  occluded: { mineral: "violet", weight: 2.75, opacity: 0.95, label: "Occluded front" },
  stationary: {
    mineral: "amber",
    weight: 2.5,
    opacity: 0.92,
    label: "Stationary front",
    dashArray: "8 5",
  },
  trough: {
    mineral: null,
    weight: 2,
    opacity: 0.85,
    label: "Surface trough",
    dashArray: "4 5",
  },
};

function buildBandStyle(
  riskLevel: 1 | 2 | 3,
  isIce: boolean,
  resolvedTheme: ResolvedTheme,
  boostFill = false
): L.PathOptions {
  const minerals = SANCTUARY_TOKENS[resolvedTheme].minerals;
  const tierIdx = riskLevel - 1;
  const palette = (
    isIce
      ? [minerals.amber, minerals.terracotta, minerals.rose]
      : [minerals.teal, minerals.cerulean, minerals.violet]
  )[tierIdx]!;
  const fillOpacity = (resolvedTheme === "dark" ? [0.16, 0.28, 0.42] : [0.15, 0.26, 0.38])[
    tierIdx
  ]!;
  return {
    color: palette.bright,
    fillColor: palette.base,
    weight: [1.5, 2, 2.75][tierIdx],
    dashArray: riskLevel === 1 ? "5 4" : undefined,
    opacity: [0.8, 0.92, 1][tierIdx],
    fillOpacity: boostFill ? fillOpacity + 0.06 : fillOpacity,
  };
}

function addGeoFeature(
  group: L.LayerGroup,
  geometry: WinterGeoJsonGeometry,
  style: L.PathOptions,
  tooltipText: string,
  createTooltip: TextTooltipFn
): void {
  try {
    L.geoJSON(geometry as unknown as GeoJSON.GeoJsonObject, { style })
      .bindTooltip(createTooltip(tooltipText), { sticky: true })
      .addTo(group);
  } catch {
    // Ignore malformed GeoJSON features from upstream feeds
  }
}

const formatInches = (value: number): string =>
  value >= 10 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, "");

function buildRegionalTooltip(point: RegionalSnowPoint): string {
  const snow = formatInches(point.snow96hIn ?? 0);
  const prefix = point.label ? `${point.label}: ` : "";
  if (point.rain96hIn !== null && point.rain96hIn >= 0.1) {
    return `${prefix}${snow}" snow · ${formatInches(point.rain96hIn)}" rain expected over next 4 days`;
  }
  if (point.precip96hIn !== null && point.precip96hIn >= 0.05) {
    return `${prefix}${snow}" snow (${formatInches(point.precip96hIn)}" liquid) expected over next 4 days`;
  }
  return `${prefix}${snow}" snow expected over next 4 days`;
}

function addRegionalSnowPoints(
  group: L.LayerGroup,
  points: readonly RegionalSnowPoint[],
  resolvedTheme: ResolvedTheme,
  createTooltip: TextTooltipFn
): void {
  const minerals = SANCTUARY_TOKENS[resolvedTheme].minerals;
  for (const point of points) {
    if (point.snow96hIn === null || point.snow96hIn < 0.5) continue;
    const tone =
      point.snow96hIn >= 8
        ? minerals.violet
        : point.snow96hIn >= 4
          ? minerals.cerulean
          : minerals.teal;
    const radius = point.snow96hIn >= 8 ? 8 : point.snow96hIn >= 4 ? 6.5 : 5;
    L.circleMarker([point.lat, point.lon], {
      radius,
      color: tone.bright,
      fillColor: tone.base,
      fillOpacity: 0.85,
      weight: 1.5,
    })
      .bindTooltip(createTooltip(buildRegionalTooltip(point)), { direction: "top" })
      .addTo(group);
  }
}

function addProbabilityBands(
  group: L.LayerGroup,
  winterMap: WinterMapApiResponse,
  view: WinterBandView,
  timeZone: string,
  resolvedTheme: ResolvedTheme,
  createTooltip: TextTooltipFn
): void {
  if (view.threshold === "wso") {
    for (const band of [...winterMap.wsoBands].sort((a, b) => a.probPct - b.probPct)) {
      const risk: 1 | 2 | 3 = band.probPct >= 50 ? 3 : band.probPct >= 30 ? 2 : 1;
      const dayLabel = formatWeekday(parseNoaaMs(band.validTime), timeZone);
      const tooltip = `${band.probPct}% chance of ${thresholdDisplayLabel("wso")}${dayLabel ? ` · through ${dayLabel}` : ""}`;
      addGeoFeature(
        group,
        band.geometry,
        buildBandStyle(risk, false, resolvedTheme, band.probPct >= 70),
        tooltip,
        createTooltip
      );
    }
    return;
  }

  const thresholdLabel = thresholdDisplayLabel(view.threshold);
  for (const band of winterMap.pwpfBands
    .filter((entry) => entry.threshold === view.threshold && entry.day === view.day)
    .sort((a, b) => a.riskLevel - b.riskLevel)) {
    const dayLabel = formatWinterDayWindow(band.validStart, band.validEnd, timeZone);
    addGeoFeature(
      group,
      band.geometry,
      buildBandStyle(band.riskLevel, view.threshold === "ice025", resolvedTheme),
      `${band.probRangeText} chance of ${thresholdLabel}${dayLabel ? ` · ${dayLabel}` : ""}`,
      createTooltip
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
  addProbabilityBands(
    group,
    opts.winterMap,
    opts.view,
    opts.timeZone,
    opts.resolved,
    opts.textTooltip
  );
  if (opts.view.showGrid) {
    addRegionalSnowPoints(group, opts.winterMap.regionalGrid, opts.resolved, opts.textTooltip);
  }
  return group;
}

function addPressureCenter(
  group: L.LayerGroup,
  center: WpcChartCenterFeature,
  resolvedTheme: ResolvedTheme,
  createTooltip: TextTooltipFn
): void {
  const palette = SANCTUARY_TOKENS[resolvedTheme];
  const isLow = center.kind === "low";
  const tone = isLow ? palette.minerals.rose : palette.minerals.cerulean;
  const baseLabel = isLow ? "Low pressure center" : "High pressure center";
  const tooltip =
    center.pressureHpa !== null ? `${baseLabel} (${center.pressureHpa} hPa)` : baseLabel;
  L.circleMarker([center.lat, center.lon], {
    radius: isLow ? 8 : 7,
    color: tone.bright,
    fillColor: isLow ? tone.base : palette.surfaces.surfaceElevated,
    fillOpacity: 0.92,
    weight: 2,
  })
    .bindTooltip(createTooltip(tooltip), { direction: "top" })
    .addTo(group);
}

export function renderStormShapeLayer(opts: {
  readonly winterMap: WinterMapApiResponse | null;
  readonly resolved: ResolvedTheme;
  readonly textTooltip: TextTooltipFn;
}): L.LayerGroup {
  const group = L.layerGroup();
  const winterMap = opts.winterMap;
  if (!winterMap) return group;
  const palette = SANCTUARY_TOKENS[opts.resolved];
  const isDark = opts.resolved === "dark";

  for (const zone of [...winterMap.chartPrecip].sort(
    (a, b) => PRECIP_ZONE_SPECS[a.kind].order - PRECIP_ZONE_SPECS[b.kind].order
  )) {
    const spec = PRECIP_ZONE_SPECS[zone.kind];
    const tone = palette.minerals[spec.mineral];
    addGeoFeature(
      group,
      zone.geometry,
      {
        color: tone.bright,
        fillColor: tone.base,
        weight: spec.weight,
        dashArray: spec.dashArray,
        fillOpacity: isDark ? spec.darkOpacity : spec.lightOpacity,
      },
      precipZoneDisplayLabel(zone.kind),
      opts.textTooltip
    );
  }

  for (const front of winterMap.chartFronts) {
    const spec = FRONT_SPECS[front.kind];
    const color = spec.mineral ? palette.minerals[spec.mineral].bright : palette.text.textSecondary;
    addGeoFeature(
      group,
      front.geometry,
      { color, weight: spec.weight, opacity: spec.opacity, dashArray: spec.dashArray },
      spec.label,
      opts.textTooltip
    );
  }

  for (const center of winterMap.chartCenters) {
    addPressureCenter(group, center, opts.resolved, opts.textTooltip);
  }
  return group;
}
