"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { LocationConfig } from "@/lib/config/locations";
import type { LocalStormReport, NexradFrame } from "@/providers/iem/client";
import type { ActiveAlert } from "@/providers/nws/client";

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

export default function RadarMapInner({
  location,
  frames,
  activeFrameIndex,
  showRadar,
  showSpc,
  showAlerts,
  spcDay1GeoJson,
  alerts,
  localStormReports,
}: RadarMapInnerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const stationLayerRef = useRef<L.LayerGroup | null>(null);
  const radarLayersRef = useRef<L.TileLayer[]>([]);
  const spcLayerRef = useRef<L.GeoJSON | null>(null);
  const alertsLayerRef = useRef<L.LayerGroup | null>(null);
  const lsrLayerRef = useRef<L.LayerGroup | null>(null);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [location.lat, location.lon],
      zoom: 8,
      zoomControl: true,
    });

    L.tileLayer("/api/tiles/basemap/{z}/{x}/{y}?r={r}&v=2", {
      attribution: "&copy; OpenStreetMap &copy; CARTO · Radar: IEM NEXRAD",
      maxZoom: 15,
    }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      radarLayersRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recenter map and redraw station markers when location changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    map.setView([location.lat, location.lon], 8);

    if (stationLayerRef.current) {
      map.removeLayer(stationLayerRef.current);
    }

    const group = L.layerGroup();
    if (location.stations.length > 0) {
      for (const st of location.stations) {
        const isPrimary = st.role === "primary";
        L.circleMarker([st.lat, st.lon], {
          radius: isPrimary ? 6 : 4,
          color: isPrimary ? "#38bdf8" : "#94a3b8",
          fillColor: isPrimary ? "#0ea5e9" : "#334155",
          fillOpacity: 0.9,
          weight: 1.5,
        })
          .bindTooltip(`${st.id} — ${st.name}`, { direction: "top" })
          .addTo(group);
      }
    } else {
      L.circleMarker([location.lat, location.lon], {
        radius: 6,
        color: "#38bdf8",
        fillColor: "#0ea5e9",
        fillOpacity: 0.9,
        weight: 1.5,
      })
        .bindTooltip(`${location.name}, ${location.state}`, { direction: "top" })
        .addTo(group);
    }

    group.addTo(map);
    stationLayerRef.current = group;
  }, [location]);

  // Build NEXRAD frame tile layers once frames arrive
  useEffect(() => {
    const map = mapRef.current;
    if (!map || frames.length === 0) return;

    for (const layer of radarLayersRef.current) {
      map.removeLayer(layer);
    }

    radarLayersRef.current = frames.map((frame, idx) =>
      L.tileLayer(frame.tileUrlTemplate, {
        opacity: showRadar && idx === activeFrameIndex ? 0.72 : 0,
        zIndex: 200 + idx,
      }).addTo(map)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames]);

  // Update visible radar frame opacity smoothly
  useEffect(() => {
    radarLayersRef.current.forEach((layer, idx) => {
      layer.setOpacity(showRadar && idx === activeFrameIndex ? 0.72 : 0);
    });
  }, [activeFrameIndex, showRadar]);

  // SPC Day 1 GeoJSON overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (spcLayerRef.current) {
      map.removeLayer(spcLayerRef.current);
      spcLayerRef.current = null;
    }

    if (!showSpc || !spcDay1GeoJson) return;

    try {
      const layer = L.geoJSON(spcDay1GeoJson as GeoJSON.GeoJsonObject, {
        style: (feature) => {
          const props = (feature?.properties ?? {}) as Record<string, string>;
          return {
            color: props.stroke || "#f59e0b",
            fillColor: props.fill || "#f59e0b",
            weight: 1.5,
            fillOpacity: 0.14,
          };
        },
        onEachFeature: (feature, lyr) => {
          const props = (feature.properties ?? {}) as Record<string, string>;
          if (props.LABEL2 || props.LABEL) {
            lyr.bindTooltip(`SPC Day 1: ${props.LABEL2 ?? props.LABEL}`);
          }
        },
      }).addTo(map);
      spcLayerRef.current = layer;
    } catch {
      // Ignore malformed external GeoJSON gracefully
    }
  }, [showSpc, spcDay1GeoJson]);

  // Active NWS Alert polygons
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (alertsLayerRef.current) {
      map.removeLayer(alertsLayerRef.current);
      alertsLayerRef.current = null;
    }

    if (!showAlerts) return;
    const group = L.layerGroup();

    for (const alert of alerts) {
      if (!alert.geometry) continue;
      try {
        L.geoJSON(alert.geometry as GeoJSON.GeoJsonObject, {
          style: {
            color: "#f43f5e",
            fillColor: "#f43f5e",
            weight: 2,
            fillOpacity: 0.16,
          },
        })
          .bindTooltip(alert.event)
          .addTo(group);
      } catch {
        // Ignore non-polygon alerts
      }
    }

    group.addTo(map);
    alertsLayerRef.current = group;
  }, [showAlerts, alerts]);

  // Local Storm Report markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (lsrLayerRef.current) {
      map.removeLayer(lsrLayerRef.current);
      lsrLayerRef.current = null;
    }

    const group = L.layerGroup();
    for (const r of localStormReports) {
      if (r.lat === null || r.lon === null) continue;
      L.circleMarker([r.lat, r.lon], {
        radius: 5,
        color: "#fbbf24",
        fillColor: "#f59e0b",
        fillOpacity: 0.85,
        weight: 1.5,
      })
        .bindTooltip(
          `${r.type}${r.magnitude ? ` (${r.magnitude})` : ""} — ${r.location}`
        )
        .addTo(group);
    }

    group.addTo(map);
    lsrLayerRef.current = group;
  }, [localStormReports]);

  return (
    <div
      ref={containerRef}
      className="h-80 w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-950"
    />
  );
}
