import { type ResolvedTheme, useTheme } from "@apadgett/design/solid";
import { SANCTUARY_TOKENS } from "@apadgett/design/tokens";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { createEffect, untrack } from "solid-js";
import type { LocationConfig } from "@/lib/config/locations";
import type { ActiveAlert, LocalStormReport, NexradFrame } from "@/lib/types/weather";
import {
  formatLsrLocation,
  formatLsrMagnitude,
  formatLsrType,
  formatSpcCategory,
} from "@/services/domain/convective-format";
import { bindCooperativeTouchPan, createLazyRadarLayerManager } from "./radar-frames";

function textTooltip(text: string): HTMLElement {
  const span = document.createElement("span");
  span.textContent = text;
  return span;
}

function basemapUrlForTheme(theme: ResolvedTheme): string {
  return `/api/tiles/basemap/{z}/{x}/{y}?r={r}&style=${theme}&v=2`;
}

function spcCategoryColors(
  formattedCategory: string | null,
  resolved: ResolvedTheme
): { readonly stroke: string; readonly fill: string } {
  const m = SANCTUARY_TOKENS[resolved].minerals;
  switch (formattedCategory) {
    case "Thunderstorm Risk":
      return { stroke: m.sage.bright, fill: m.sage.base };
    case "Marginal Risk":
      return { stroke: m.teal.bright, fill: m.teal.base };
    case "Slight Risk":
      return { stroke: m.amber.bright, fill: m.amber.base };
    case "Enhanced Risk":
      return { stroke: m.terracotta.bright, fill: m.terracotta.base };
    case "Moderate Risk":
      return { stroke: m.rose.bright, fill: m.rose.base };
    case "High Risk":
      return { stroke: m.violet.bright, fill: m.violet.base };
    default:
      return { stroke: m.amber.bright, fill: m.amber.base };
  }
}

function buildStationMarkersLayer(location: LocationConfig, resolved: ResolvedTheme): L.LayerGroup {
  const group = L.layerGroup();
  const palette = SANCTUARY_TOKENS[resolved];
  const primaryColor = palette.minerals.cerulean.bright;
  const primaryFill = palette.minerals.cerulean.base;
  const secondaryColor = palette.text.muted;
  const secondaryFill = palette.surfaces.surfaceElevated;

  if (location.stations.length === 0) {
    L.circleMarker([location.lat, location.lon], {
      radius: 6,
      color: primaryColor,
      fillColor: primaryFill,
      fillOpacity: 0.9,
      weight: 1.5,
    })
      .bindTooltip(textTooltip(`${location.name}, ${location.state}`), { direction: "top" })
      .addTo(group);
    return group;
  }

  for (const st of location.stations) {
    const isPrimary = st.role === "primary";
    const stationTooltip =
      st.name && st.name.trim().toUpperCase() !== st.id.trim().toUpperCase()
        ? `${st.name} (${st.id})`
        : st.id;
    L.circleMarker([st.lat, st.lon], {
      radius: isPrimary ? 6 : 4,
      color: isPrimary ? primaryColor : secondaryColor,
      fillColor: isPrimary ? primaryFill : secondaryFill,
      fillOpacity: 0.9,
      weight: 1.5,
    })
      .bindTooltip(textTooltip(stationTooltip), { direction: "top" })
      .addTo(group);
  }
  return group;
}

function buildSpcGeoJsonLayer(geo: unknown, resolved: ResolvedTheme): L.GeoJSON | null {
  try {
    return L.geoJSON(geo as GeoJSON.GeoJsonObject, {
      filter: (feature) => {
        const p = (feature?.properties ?? {}) as Record<string, unknown>;
        const label = typeof p.LABEL === "string" ? p.LABEL : null;
        const label2 = typeof p.LABEL2 === "string" ? p.LABEL2 : null;
        return (formatSpcCategory(label) ?? formatSpcCategory(label2)) !== null;
      },
      style: (feature) => {
        const p = (feature?.properties ?? {}) as Record<string, unknown>;
        const label = typeof p.LABEL === "string" ? p.LABEL : null;
        const label2 = typeof p.LABEL2 === "string" ? p.LABEL2 : null;
        const colors = spcCategoryColors(
          formatSpcCategory(label) ?? formatSpcCategory(label2),
          resolved
        );
        return {
          color: colors.stroke,
          fillColor: colors.fill,
          weight: 2,
          fillOpacity: resolved === "dark" ? 0.18 : 0.16,
        };
      },
      onEachFeature: (feature, lyr) => {
        const p = (feature.properties ?? {}) as Record<string, unknown>;
        const label = typeof p.LABEL === "string" ? p.LABEL : null;
        const label2 = typeof p.LABEL2 === "string" ? p.LABEL2 : null;
        const formatted = formatSpcCategory(label) ?? formatSpcCategory(label2);
        if (formatted) lyr.bindTooltip(textTooltip(`Storm Outlook: ${formatted}`));
      },
    });
  } catch {
    return null;
  }
}

function buildAlertsLayer(alerts: readonly ActiveAlert[], resolved: ResolvedTheme): L.LayerGroup {
  const group = L.layerGroup();
  const alertRose = SANCTUARY_TOKENS[resolved].minerals.rose.base;
  for (const alert of alerts) {
    if (!alert.geometry) continue;
    try {
      L.geoJSON(alert.geometry as GeoJSON.GeoJsonObject, {
        style: { color: alertRose, fillColor: alertRose, weight: 2, fillOpacity: 0.16 },
      })
        .bindTooltip(textTooltip(alert.event))
        .addTo(group);
    } catch {
      // Ignore non-polygon alerts
    }
  }
  return group;
}

function buildLsrLayer(
  reports: readonly LocalStormReport[],
  resolved: ResolvedTheme
): L.LayerGroup {
  const group = L.layerGroup();
  const amber = SANCTUARY_TOKENS[resolved].minerals.amber;
  for (const r of reports) {
    if (r.lat === null || r.lon === null) continue;
    L.circleMarker([r.lat, r.lon], {
      radius: 5,
      color: amber.bright,
      fillColor: amber.base,
      fillOpacity: 0.85,
      weight: 1.5,
    })
      .bindTooltip(
        textTooltip(
          `${formatLsrType(r.type)}${r.magnitude ? ` (${formatLsrMagnitude(r.magnitude)})` : ""} · ${formatLsrLocation(r.location)}`
        )
      )
      .addTo(group);
  }
  return group;
}

interface RadarMapInnerProps {
  readonly location: LocationConfig;
  readonly frames: readonly NexradFrame[];
  readonly activeFrameIndex: number;
  readonly preloadAdjacent: boolean;
  readonly showRadar: boolean;
  readonly showSpc: boolean;
  readonly showAlerts: boolean;
  readonly spcDay1GeoJson: unknown | null;
  readonly alerts: readonly ActiveAlert[];
  readonly localStormReports: readonly LocalStormReport[];
  readonly recenterSeq: number;
  readonly panUnlocked: boolean;
  readonly isTouchDevice: boolean;
  readonly visible?: boolean;
  readonly onTileErrorChange?: (degraded: boolean) => void;
}

function bindOverlayEffects(
  getMap: () => L.Map | null,
  props: RadarMapInnerProps,
  resolvedTheme: () => ResolvedTheme
): void {
  let stationLayer: L.LayerGroup | null = null;
  let spcLayer: L.GeoJSON | null = null;
  let alertsLayer: L.LayerGroup | null = null;
  let lsrLayer: L.LayerGroup | null = null;

  createEffect(
    () => ({ location: props.location, resolved: resolvedTheme() }),
    ({ location, resolved }) => {
      const m = getMap();
      if (!m) return;
      if (stationLayer) m.removeLayer(stationLayer);
      stationLayer = buildStationMarkersLayer(location, resolved).addTo(m);
    }
  );
  createEffect(
    () => ({ show: props.showSpc, geo: props.spcDay1GeoJson, resolved: resolvedTheme() }),
    ({ show, geo, resolved }) => {
      const m = getMap();
      if (!m) return;
      if (spcLayer) {
        m.removeLayer(spcLayer);
        spcLayer = null;
      }
      if (!show || !geo) return;
      const layer = buildSpcGeoJsonLayer(geo, resolved);
      if (layer) spcLayer = layer.addTo(m);
    }
  );
  createEffect(
    () => ({ show: props.showAlerts, alerts: props.alerts, resolved: resolvedTheme() }),
    ({ show, alerts, resolved }) => {
      const m = getMap();
      if (!m) return;
      if (alertsLayer) {
        m.removeLayer(alertsLayer);
        alertsLayer = null;
      }
      if (show) alertsLayer = buildAlertsLayer(alerts, resolved).addTo(m);
    }
  );
  createEffect(
    () => ({ reports: props.localStormReports, resolved: resolvedTheme() }),
    ({ reports, resolved }) => {
      const m = getMap();
      if (!m) return;
      if (lsrLayer) {
        m.removeLayer(lsrLayer);
        lsrLayer = null;
      }
      lsrLayer = buildLsrLayer(reports, resolved).addTo(m);
    }
  );
}

export default function RadarMapInner(props: RadarMapInnerProps) {
  const theme = useTheme();
  let containerRef: HTMLDivElement | undefined;
  let map: L.Map | null = null;
  let basemapLayer: L.TileLayer | null = null;
  let currentBasemapTheme: ResolvedTheme | null = null;
  let pendingViewLocation: LocationConfig | null = null;
  let revealRafId: number | null = null;
  const radarFrames = createLazyRadarLayerManager((degraded) =>
    props.onTileErrorChange?.(degraded)
  );

  createEffect(
    () => true,
    () => {
      if (!containerRef || map) return;
      const instance = L.map(containerRef, {
        center: [props.location.lat, props.location.lon],
        zoom: 8,
        zoomControl: true,
        scrollWheelZoom: false,
        dragging: !props.isTouchDevice || props.panUnlocked,
      });

      const initialTheme = theme.resolved();
      basemapLayer = L.tileLayer(basemapUrlForTheme(initialTheme), {
        attribution: "&copy; OpenStreetMap &copy; CARTO · Radar: IEM NEXRAD",
        maxZoom: 15,
      }).addTo(instance);
      currentBasemapTheme = initialTheme;
      map = instance;

      const unbindTouch = bindCooperativeTouchPan(
        containerRef,
        instance,
        () => props.isTouchDevice,
        () => props.panUnlocked
      );

      return () => {
        if (revealRafId !== null) {
          window.cancelAnimationFrame(revealRafId);
          revealRafId = null;
        }
        pendingViewLocation = null;
        unbindTouch();
        radarFrames.reset(instance);
        instance.remove();
        map = null;
        basemapLayer = null;
        currentBasemapTheme = null;
      };
    }
  );

  createEffect(
    () => ({ unlocked: props.panUnlocked, touch: props.isTouchDevice }),
    ({ unlocked, touch }) => {
      if (!map) return;
      if (!touch || unlocked) map.dragging.enable();
      else map.dragging.disable();
    }
  );
  createEffect(
    () => props.visible,
    (vis) => {
      if (vis === false || !map) return;
      if (revealRafId !== null) window.cancelAnimationFrame(revealRafId);
      revealRafId = window.requestAnimationFrame(() => {
        revealRafId = null;
        if (!map) return;
        map.invalidateSize();
        if (pendingViewLocation) {
          const loc = pendingViewLocation;
          pendingViewLocation = null;
          map.setView([loc.lat, loc.lon], 8, { animate: false });
        }
      });
    }
  );
  createEffect(
    () => theme.resolved(),
    (resolved) => {
      if (!basemapLayer || currentBasemapTheme === resolved) return;
      currentBasemapTheme = resolved;
      basemapLayer.setUrl(basemapUrlForTheme(resolved));
    }
  );
  createEffect(
    () => ({ loc: props.location, seq: props.recenterSeq }),
    ({ loc }) => {
      if (!map) return;
      if (untrack(() => props.visible) === false) {
        pendingViewLocation = loc;
        return;
      }
      pendingViewLocation = null;
      map.setView([loc.lat, loc.lon], 8);
    }
  );
  createEffect(
    () => props.frames,
    () => radarFrames.reset(map)
  );
  createEffect(
    () => ({
      frames: props.frames,
      idx: props.activeFrameIndex,
      show: props.showRadar,
      preload: props.preloadAdjacent,
    }),
    ({ frames, idx, show, preload }) => {
      if (map) radarFrames.sync(map, frames, idx, show, preload);
    }
  );

  bindOverlayEffects(
    () => map,
    props,
    () => theme.resolved()
  );

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={`Interactive radar map for ${props.location.name}, ${props.location.state}`}
      class="h-80 w-full overflow-hidden bg-surface-calm sm:h-96"
    />
  );
}
