import { type ResolvedTheme, useTheme } from "@apadgett/design/solid";
import { SANCTUARY_TOKENS } from "@apadgett/design/tokens";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { createEffect } from "solid-js";
import type { LocationConfig } from "@/lib/config/locations";
import type { ActiveAlert, LocalStormReport, NexradFrame } from "@/lib/types/weather";
import {
  formatLsrLocation,
  formatLsrMagnitude,
  formatLsrType,
  formatSpcCategory,
} from "@/services/domain/convective-format";

function textTooltip(text: string): HTMLElement {
  const span = document.createElement("span");
  span.textContent = text;
  return span;
}

function basemapUrlForTheme(theme: ResolvedTheme): string {
  return `/api/tiles/basemap/{z}/{x}/{y}?r={r}&style=${theme}&v=2`;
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
  const fallbackAmber = SANCTUARY_TOKENS[resolved].minerals.amber.base;
  try {
    return L.geoJSON(geo as GeoJSON.GeoJsonObject, {
      filter: (feature) => {
        const p = (feature?.properties ?? {}) as Record<string, unknown>;
        const label = typeof p.LABEL === "string" ? p.LABEL : null;
        const label2 = typeof p.LABEL2 === "string" ? p.LABEL2 : null;
        return (formatSpcCategory(label) ?? formatSpcCategory(label2)) !== null;
      },
      style: (feature) => {
        const p = (feature?.properties ?? {}) as Record<string, string>;
        return {
          color: p.stroke || fallbackAmber,
          fillColor: p.fill || fallbackAmber,
          weight: 1.5,
          fillOpacity: 0.14,
        };
      },
      onEachFeature: (feature, lyr) => {
        const p = (feature.properties ?? {}) as Record<string, unknown>;
        const label = typeof p.LABEL === "string" ? p.LABEL : null;
        const label2 = typeof p.LABEL2 === "string" ? p.LABEL2 : null;
        const formatted = formatSpcCategory(label) ?? formatSpcCategory(label2);
        if (formatted) {
          lyr.bindTooltip(textTooltip(`Storm Outlook: ${formatted}`));
        }
      },
    });
  } catch {
    // Ignore malformed external GeoJSON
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
        style: {
          color: alertRose,
          fillColor: alertRose,
          weight: 2,
          fillOpacity: 0.16,
        },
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
  readonly showRadar: boolean;
  readonly showSpc: boolean;
  readonly showAlerts: boolean;
  readonly spcDay1GeoJson: unknown | null;
  readonly alerts: readonly ActiveAlert[];
  readonly localStormReports: readonly LocalStormReport[];
}

export default function RadarMapInner(props: RadarMapInnerProps) {
  const theme = useTheme();
  let containerRef: HTMLDivElement | undefined;
  let map: L.Map | null = null;
  let basemapLayer: L.TileLayer | null = null;
  let currentBasemapTheme: ResolvedTheme | null = null;
  let stationLayer: L.LayerGroup | null = null;
  let radarLayers: L.TileLayer[] = [];
  let spcLayer: L.GeoJSON | null = null;
  let alertsLayer: L.LayerGroup | null = null;
  let lsrLayer: L.LayerGroup | null = null;

  createEffect(
    () => true,
    () => {
      if (!containerRef || map) return;
      const instance = L.map(containerRef, {
        center: [props.location.lat, props.location.lon],
        zoom: 8,
        zoomControl: true,
        scrollWheelZoom: false,
      });

      const initialTheme = theme.resolved();
      basemapLayer = L.tileLayer(basemapUrlForTheme(initialTheme), {
        attribution: "&copy; OpenStreetMap &copy; CARTO · Radar: IEM NEXRAD",
        maxZoom: 15,
      }).addTo(instance);
      currentBasemapTheme = initialTheme;
      map = instance;

      return () => {
        instance.remove();
        map = null;
        basemapLayer = null;
        currentBasemapTheme = null;
        radarLayers = [];
      };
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
    () => props.location,
    (location) => {
      map?.setView([location.lat, location.lon], 8);
    }
  );

  createEffect(
    () => ({ location: props.location, resolved: theme.resolved() }),
    ({ location, resolved }) => {
      if (!map) return;
      if (stationLayer) map.removeLayer(stationLayer);
      stationLayer = buildStationMarkersLayer(location, resolved).addTo(map);
    }
  );

  createEffect(
    () => props.frames,
    (frames) => {
      if (!map || frames.length === 0) return;
      for (const layer of radarLayers) map.removeLayer(layer);
      radarLayers = frames.map((frame, idx) =>
        L.tileLayer(frame.tileUrlTemplate, {
          opacity: props.showRadar && idx === props.activeFrameIndex ? 0.72 : 0,
          zIndex: 200 + idx,
        }).addTo(map!)
      );
    }
  );

  createEffect(
    () => ({ idx: props.activeFrameIndex, show: props.showRadar }),
    ({ idx, show }) => {
      radarLayers.forEach((layer, i) => {
        layer.setOpacity(show && i === idx ? 0.72 : 0);
      });
    }
  );

  createEffect(
    () => ({ show: props.showSpc, geo: props.spcDay1GeoJson, resolved: theme.resolved() }),
    ({ show, geo, resolved }) => {
      if (!map) return;
      if (spcLayer) {
        map.removeLayer(spcLayer);
        spcLayer = null;
      }
      if (!show || !geo) return;
      const layer = buildSpcGeoJsonLayer(geo, resolved);
      if (layer) spcLayer = layer.addTo(map);
    }
  );

  createEffect(
    () => ({ show: props.showAlerts, alerts: props.alerts, resolved: theme.resolved() }),
    ({ show, alerts, resolved }) => {
      if (!map) return;
      if (alertsLayer) {
        map.removeLayer(alertsLayer);
        alertsLayer = null;
      }
      if (!show) return;
      alertsLayer = buildAlertsLayer(alerts, resolved).addTo(map);
    }
  );

  createEffect(
    () => ({ reports: props.localStormReports, resolved: theme.resolved() }),
    ({ reports, resolved }) => {
      if (!map) return;
      if (lsrLayer) {
        map.removeLayer(lsrLayer);
        lsrLayer = null;
      }
      lsrLayer = buildLsrLayer(reports, resolved).addTo(map);
    }
  );

  return <div ref={containerRef} class="h-80 w-full overflow-hidden bg-surface-calm sm:h-96" />;
}
