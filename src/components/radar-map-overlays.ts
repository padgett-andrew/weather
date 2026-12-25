import type { ResolvedTheme } from "@apadgett/design/solid";
import { SANCTUARY_TOKENS } from "@apadgett/design/tokens";
import L from "leaflet";
import type { LocationConfig } from "@/lib/config/locations";
import type { ActiveAlert, LocalStormReport } from "@/lib/types/weather";
import {
  formatLsrLocation,
  formatLsrMagnitude,
  formatLsrType,
  formatSpcCategory,
} from "@/services/domain/convective-format";

const SPC_MINERALS: Record<string, keyof typeof SANCTUARY_TOKENS.dark.minerals> = {
  "Thunderstorm Risk": "sage",
  "Marginal Risk": "teal",
  "Slight Risk": "amber",
  "Enhanced Risk": "terracotta",
  "Moderate Risk": "rose",
  "High Risk": "violet",
};

export function textTooltip(text: string): HTMLElement {
  const span = document.createElement("span");
  span.textContent = text;
  return span;
}

export function buildStationMarkersLayer(
  location: LocationConfig,
  resolvedTheme: ResolvedTheme
): L.LayerGroup {
  const group = L.layerGroup();
  const palette = SANCTUARY_TOKENS[resolvedTheme];
  const primaryTone = palette.minerals.cerulean;

  if (location.stations.length === 0) {
    L.circleMarker([location.lat, location.lon], {
      radius: 6,
      color: primaryTone.bright,
      fillColor: primaryTone.base,
      fillOpacity: 0.9,
      weight: 1.5,
    })
      .bindTooltip(textTooltip(`${location.name}, ${location.state}`), { direction: "top" })
      .addTo(group);
    return group;
  }

  for (const station of location.stations) {
    const isPrimary = station.role === "primary";
    const tooltipText =
      station.name && station.name.trim().toUpperCase() !== station.id.trim().toUpperCase()
        ? `${station.name} (${station.id})`
        : station.id;
    L.circleMarker([station.lat, station.lon], {
      radius: isPrimary ? 6 : 4,
      color: isPrimary ? primaryTone.bright : palette.text.muted,
      fillColor: isPrimary ? primaryTone.base : palette.surfaces.surfaceElevated,
      fillOpacity: 0.9,
      weight: 1.5,
    })
      .bindTooltip(textTooltip(tooltipText), { direction: "top" })
      .addTo(group);
  }
  return group;
}

function extractSpcLabel(feature: GeoJSON.Feature | undefined): string | null {
  const props = (feature?.properties ?? {}) as Record<string, unknown>;
  const labelPrimary = typeof props.LABEL === "string" ? props.LABEL : null;
  const labelSecondary = typeof props.LABEL2 === "string" ? props.LABEL2 : null;
  return formatSpcCategory(labelPrimary) ?? formatSpcCategory(labelSecondary);
}

export function buildSpcLayer(geoJson: unknown, resolvedTheme: ResolvedTheme): L.GeoJSON | null {
  const minerals = SANCTUARY_TOKENS[resolvedTheme].minerals;
  try {
    return L.geoJSON(geoJson as GeoJSON.GeoJsonObject, {
      filter: (feature) => extractSpcLabel(feature) !== null,
      style: (feature) => {
        const tone = minerals[SPC_MINERALS[extractSpcLabel(feature) ?? ""] ?? "amber"];
        return {
          color: tone.bright,
          fillColor: tone.base,
          weight: 2,
          fillOpacity: resolvedTheme === "dark" ? 0.18 : 0.16,
        };
      },
      onEachFeature: (feature, layer) => {
        const label = extractSpcLabel(feature);
        if (label) layer.bindTooltip(textTooltip(`Storm Outlook: ${label}`));
      },
    });
  } catch {
    return null;
  }
}

export function buildAlertsLayer(
  alerts: readonly ActiveAlert[],
  resolvedTheme: ResolvedTheme
): L.LayerGroup {
  const group = L.layerGroup();
  const rose = SANCTUARY_TOKENS[resolvedTheme].minerals.rose.base;
  const style = { color: rose, fillColor: rose, weight: 2, fillOpacity: 0.16 };
  for (const alert of alerts) {
    if (!alert.geometry) continue;
    try {
      L.geoJSON(alert.geometry as GeoJSON.GeoJsonObject, { style })
        .bindTooltip(textTooltip(alert.event))
        .addTo(group);
    } catch {
      // Ignore non-polygon alerts
    }
  }
  return group;
}

export function buildLsrLayer(
  reports: readonly LocalStormReport[],
  resolvedTheme: ResolvedTheme
): L.LayerGroup {
  const group = L.layerGroup();
  const amber = SANCTUARY_TOKENS[resolvedTheme].minerals.amber;
  const markerStyle = {
    radius: 5,
    color: amber.bright,
    fillColor: amber.base,
    fillOpacity: 0.85,
    weight: 1.5,
  };
  for (const report of reports) {
    if (report.lat === null || report.lon === null) continue;
    const magnitudeText = report.magnitude ? ` (${formatLsrMagnitude(report.magnitude)})` : "";
    const tooltipText = `${formatLsrType(report.type)}${magnitudeText} · ${formatLsrLocation(report.location)}`;
    L.circleMarker([report.lat, report.lon], markerStyle)
      .bindTooltip(textTooltip(tooltipText))
      .addTo(group);
  }
  return group;
}
