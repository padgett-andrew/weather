import { type ResolvedTheme, useTheme } from "@apadgett/design/solid";
import { SANCTUARY_TOKENS } from "@apadgett/design/tokens";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { createEffect, untrack } from "solid-js";
import type { LocationConfig } from "@/lib/config/locations";
import type { ConvectiveApiResponse, WinterMapApiResponse } from "@/lib/types/dashboard";
import type { ActiveAlert, LocalStormReport } from "@/lib/types/weather";
import {
  formatLsrLocation,
  formatLsrMagnitude,
  formatLsrType,
  formatSpcCategory,
} from "@/services/domain/convective-format";
import { bindCooperativeTouchPan, createLazyRadarLayerManager } from "./radar-frames";
import {
  type RadarMapMode,
  renderProbabilisticBandsLayer,
  renderStormShapeLayer,
  type WinterBandView,
} from "./radar-winter-layers";

const SPC_MINERALS: Record<string, keyof typeof SANCTUARY_TOKENS.dark.minerals> = {
  "Thunderstorm Risk": "sage",
  "Marginal Risk": "teal",
  "Slight Risk": "amber",
  "Enhanced Risk": "terracotta",
  "Moderate Risk": "rose",
  "High Risk": "violet",
};

function textTooltip(text: string): HTMLElement {
  const span = document.createElement("span");
  span.textContent = text;
  return span;
}

const basemapUrl = (t: ResolvedTheme): string =>
  `/api/tiles/basemap/{z}/{x}/{y}?r={r}&style=${t}&v=2`;
const reducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const bringToFront = (g: L.LayerGroup | null): void => {
  g?.eachLayer((l) => {
    if ("bringToFront" in l && typeof l.bringToFront === "function") l.bringToFront();
  });
};
const swap = <T extends L.Layer>(m: L.Map, prev: T | null, next: T | null): T | null => {
  if (prev) m.removeLayer(prev);
  return next ? next.addTo(m) : null;
};

function buildStationMarkersLayer(loc: LocationConfig, res: ResolvedTheme): L.LayerGroup {
  const group = L.layerGroup();
  const pal = SANCTUARY_TOKENS[res];
  const pri = pal.minerals.cerulean;
  if (loc.stations.length === 0) {
    const o = { radius: 6, color: pri.bright, fillColor: pri.base, fillOpacity: 0.9, weight: 1.5 };
    L.circleMarker([loc.lat, loc.lon], o)
      .bindTooltip(textTooltip(`${loc.name}, ${loc.state}`), { direction: "top" })
      .addTo(group);
    return group;
  }
  for (const st of loc.stations) {
    const p = st.role === "primary";
    const tip =
      st.name && st.name.trim().toUpperCase() !== st.id.trim().toUpperCase()
        ? `${st.name} (${st.id})`
        : st.id;
    const o = {
      radius: p ? 6 : 4,
      color: p ? pri.bright : pal.text.muted,
      fillColor: p ? pri.base : pal.surfaces.surfaceElevated,
      fillOpacity: 0.9,
      weight: 1.5,
    };
    L.circleMarker([st.lat, st.lon], o)
      .bindTooltip(textTooltip(tip), { direction: "top" })
      .addTo(group);
  }
  return group;
}

function spcLabel(f: GeoJSON.Feature | undefined): string | null {
  const p = (f?.properties ?? {}) as Record<string, unknown>;
  const l1 = typeof p.LABEL === "string" ? p.LABEL : null;
  const l2 = typeof p.LABEL2 === "string" ? p.LABEL2 : null;
  return formatSpcCategory(l1) ?? formatSpcCategory(l2);
}

function buildSpcLayer(geo: unknown, res: ResolvedTheme): L.GeoJSON | null {
  const m = SANCTUARY_TOKENS[res].minerals;
  try {
    return L.geoJSON(geo as GeoJSON.GeoJsonObject, {
      filter: (f) => spcLabel(f) !== null,
      style: (f) => {
        const t = m[SPC_MINERALS[spcLabel(f) ?? ""] ?? "amber"];
        return {
          color: t.bright,
          fillColor: t.base,
          weight: 2,
          fillOpacity: res === "dark" ? 0.18 : 0.16,
        };
      },
      onEachFeature: (f, lyr) => {
        const lbl = spcLabel(f);
        if (lbl) lyr.bindTooltip(textTooltip(`Storm Outlook: ${lbl}`));
      },
    });
  } catch {
    return null;
  }
}

function buildAlertsLayer(alerts: readonly ActiveAlert[], res: ResolvedTheme): L.LayerGroup {
  const group = L.layerGroup();
  const rose = SANCTUARY_TOKENS[res].minerals.rose.base;
  const style = { color: rose, fillColor: rose, weight: 2, fillOpacity: 0.16 };
  for (const a of alerts) {
    if (!a.geometry) continue;
    try {
      L.geoJSON(a.geometry as GeoJSON.GeoJsonObject, { style })
        .bindTooltip(textTooltip(a.event))
        .addTo(group);
    } catch {
      // Ignore non-polygon alerts
    }
  }
  return group;
}

function buildLsrLayer(reports: readonly LocalStormReport[], res: ResolvedTheme): L.LayerGroup {
  const group = L.layerGroup();
  const a = SANCTUARY_TOKENS[res].minerals.amber;
  const o = { radius: 5, color: a.bright, fillColor: a.base, fillOpacity: 0.85, weight: 1.5 };
  for (const r of reports) {
    if (r.lat === null || r.lon === null) continue;
    const mag = r.magnitude ? ` (${formatLsrMagnitude(r.magnitude)})` : "";
    L.circleMarker([r.lat, r.lon], o)
      .bindTooltip(textTooltip(`${formatLsrType(r.type)}${mag} · ${formatLsrLocation(r.location)}`))
      .addTo(group);
  }
  return group;
}

interface RadarLayerFlags {
  readonly idx: number;
  readonly preload: boolean;
  readonly radar: boolean;
  readonly spc: boolean;
  readonly alerts: boolean;
}

interface RadarMapInnerProps {
  readonly location: LocationConfig;
  readonly mode: RadarMapMode;
  readonly targetZoom: number;
  readonly convective: ConvectiveApiResponse | null;
  readonly layers: RadarLayerFlags;
  readonly alerts: readonly ActiveAlert[];
  readonly winterMap: WinterMapApiResponse | null;
  readonly bandView: WinterBandView;
  readonly recenterSeq: number;
  readonly panUnlocked: boolean;
  readonly isTouchDevice: boolean;
  readonly visible?: boolean;
  readonly onTileErrorChange?: (degraded: boolean) => void;
}

function bindOverlayEffects(
  getMap: () => L.Map | null,
  props: RadarMapInnerProps,
  theme: () => ResolvedTheme
): void {
  let station: L.LayerGroup | null = null;
  let spc: L.GeoJSON | null = null;
  let alerts: L.LayerGroup | null = null;
  let lsr: L.LayerGroup | null = null;
  let winter: L.LayerGroup | null = null;

  createEffect(
    () => ({ loc: props.location, r: theme() }),
    ({ loc, r }) => {
      const m = getMap();
      if (!m) return;
      station = swap(m, station, buildStationMarkersLayer(loc, r));
      bringToFront(station);
    }
  );
  createEffect(
    () => ({
      on: props.mode === "radar",
      showSpc: props.layers.spc,
      conv: props.convective,
      r: theme(),
    }),
    ({ on, showSpc, conv, r }) => {
      const m = getMap();
      if (!m) return;
      spc = swap(
        m,
        spc,
        on && showSpc && conv?.spcDay1GeoJson ? buildSpcLayer(conv.spcDay1GeoJson, r) : null
      );
      lsr = swap(m, lsr, on ? buildLsrLayer(conv?.localStormReports ?? [], r) : null);
    }
  );
  createEffect(
    () => ({ show: props.layers.alerts, list: props.alerts, r: theme() }),
    ({ show, list, r }) => {
      const m = getMap();
      if (!m) return;
      alerts = swap(m, alerts, show ? buildAlertsLayer(list, r) : null);
      bringToFront(station);
    }
  );
  createEffect(
    () => ({
      mode: props.mode,
      winterMap: props.winterMap,
      view: props.bandView,
      timeZone: props.location.timezone,
      resolved: theme(),
    }),
    (s) => {
      const m = getMap();
      if (!m) return;
      const next =
        s.mode === "bands"
          ? renderProbabilisticBandsLayer({ ...s, textTooltip })
          : s.mode === "shape"
            ? renderStormShapeLayer({ winterMap: s.winterMap, resolved: s.resolved, textTooltip })
            : null;
      winter = swap(m, winter, next);
      bringToFront(alerts);
      bringToFront(station);
    }
  );
}

export default function RadarMapInner(props: RadarMapInnerProps) {
  const theme = useTheme();
  let containerRef: HTMLDivElement | undefined;
  let map: L.Map | null = null;
  let basemap: L.TileLayer | null = null;
  let basemapTheme: ResolvedTheme | null = null;
  let pending: { readonly loc: LocationConfig; readonly zoom: number } | null = null;
  let rafId: number | null = null;
  let viewReady = false;
  const radarFrames = createLazyRadarLayerManager((d) => props.onTileErrorChange?.(d));

  createEffect(
    () => true,
    () => {
      if (!containerRef || map) return;
      const inst = L.map(containerRef, {
        center: [props.location.lat, props.location.lon],
        zoom: props.targetZoom,
        zoomControl: true,
        scrollWheelZoom: false,
        dragging: !props.isTouchDevice || props.panUnlocked,
      });
      basemapTheme = theme.resolved();
      basemap = L.tileLayer(basemapUrl(basemapTheme), {
        attribution: "&copy; OpenStreetMap &copy; CARTO · IEM / NOAA",
        maxZoom: 15,
      }).addTo(inst);
      map = inst;
      const unbind = bindCooperativeTouchPan(
        containerRef,
        inst,
        () => props.isTouchDevice,
        () => props.panUnlocked
      );
      return () => {
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        rafId = pending = basemap = basemapTheme = map = null;
        viewReady = false;
        unbind();
        radarFrames.reset(inst);
        inst.remove();
      };
    }
  );
  createEffect(
    () => ({ unlocked: props.panUnlocked, touch: props.isTouchDevice }),
    ({ unlocked, touch }) => {
      if (map) !touch || unlocked ? map.dragging.enable() : map.dragging.disable();
    }
  );
  createEffect(
    () => props.visible,
    (vis) => {
      if (vis === false || !map) return;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (!map) return;
        map.invalidateSize();
        if (pending) {
          const v = pending;
          pending = null;
          map.setView([v.loc.lat, v.loc.lon], v.zoom, { animate: false });
        }
      });
    }
  );
  createEffect(
    () => theme.resolved(),
    (r) => {
      if (!basemap || basemapTheme === r) return;
      basemapTheme = r;
      basemap.setUrl(basemapUrl(r));
    }
  );
  createEffect(
    () => ({ loc: props.location, zoom: props.targetZoom, seq: props.recenterSeq }),
    ({ loc, zoom }) => {
      if (!map) return;
      if (!viewReady) {
        viewReady = true;
        return;
      }
      if (untrack(() => props.visible) === false) {
        pending = { loc, zoom };
        return;
      }
      pending = null;
      map.setView([loc.lat, loc.lon], zoom, { animate: !reducedMotion() });
    }
  );
  createEffect(
    () => props.convective?.nexradFrames ?? [],
    () => radarFrames.reset(map)
  );
  createEffect(
    () => ({
      frames: props.convective?.nexradFrames ?? [],
      l: props.layers,
      isRadar: props.mode === "radar",
    }),
    ({ frames, l, isRadar }) => {
      if (map) radarFrames.sync(map, frames, l.idx, isRadar && l.radar, l.preload);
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
      aria-label={`Interactive radar and storm map for ${props.location.name}, ${props.location.state}`}
      class="h-80 w-full overflow-hidden bg-surface-calm sm:h-96"
    />
  );
}
