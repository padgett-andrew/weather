import { type ResolvedTheme, useTheme } from "@apadgett/design/solid";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { createEffect, untrack } from "solid-js";
import type { LocationConfig } from "@/lib/config/locations";
import type { ConvectiveApiResponse, WinterMapApiResponse } from "@/lib/types/dashboard";
import type { ActiveAlert } from "@/lib/types/weather";
import { bindCooperativeTouchPan, createLazyRadarLayerManager } from "./radar-frames";
import {
  buildAlertsLayer,
  buildLsrLayer,
  buildSpcLayer,
  buildStationMarkersLayer,
  textTooltip,
} from "./radar-map-overlays";
import type { RadarMapMode, WinterBandView } from "./radar-winter-helpers";
import { renderProbabilisticBandsLayer, renderStormShapeLayer } from "./radar-winter-layers";

const LABELS_PANE_NAME = "cartoLabels";

const basemapBaseUrl = (theme: ResolvedTheme): string =>
  `/api/tiles/basemap/{z}/{x}/{y}?r={r}&style=${theme}_nolabels&v=3`;

const basemapLabelsUrl = (theme: ResolvedTheme): string =>
  `/api/tiles/basemap/{z}/{x}/{y}?r={r}&style=${theme}_only_labels&v=3`;

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const bringGroupToFront = (group: L.LayerGroup | null): void => {
  group?.eachLayer((layer) => {
    if ("bringToFront" in layer && typeof layer.bringToFront === "function") {
      layer.bringToFront();
    }
  });
};

const swapLayer = <T extends L.Layer>(map: L.Map, prev: T | null, next: T | null): T | null => {
  if (prev) map.removeLayer(prev);
  return next ? next.addTo(map) : null;
};

interface RadarLayerFlags {
  readonly frameIndex: number;
  readonly preloadAdjacent: boolean;
  readonly showRadar: boolean;
  readonly showSpc: boolean;
  readonly showAlerts: boolean;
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
  getTheme: () => ResolvedTheme
): void {
  let stationLayer: L.LayerGroup | null = null;
  let spcLayer: L.GeoJSON | null = null;
  let alertsLayer: L.LayerGroup | null = null;
  let lsrLayer: L.LayerGroup | null = null;
  let winterLayer: L.LayerGroup | null = null;

  createEffect(
    () => ({ location: props.location, resolvedTheme: getTheme() }),
    ({ location, resolvedTheme }) => {
      const map = getMap();
      if (!map) return;
      stationLayer = swapLayer(
        map,
        stationLayer,
        buildStationMarkersLayer(location, resolvedTheme)
      );
      bringGroupToFront(stationLayer);
    }
  );
  createEffect(
    () => ({
      isRadarMode: props.mode === "radar",
      showSpc: props.layers.showSpc,
      convective: props.convective,
      resolvedTheme: getTheme(),
    }),
    ({ isRadarMode, showSpc, convective, resolvedTheme }) => {
      const map = getMap();
      if (!map) return;
      spcLayer = swapLayer(
        map,
        spcLayer,
        isRadarMode && showSpc && convective?.spcDay1GeoJson
          ? buildSpcLayer(convective.spcDay1GeoJson, resolvedTheme)
          : null
      );
      lsrLayer = swapLayer(
        map,
        lsrLayer,
        isRadarMode ? buildLsrLayer(convective?.localStormReports ?? [], resolvedTheme) : null
      );
    }
  );
  createEffect(
    () => ({
      showAlerts: props.layers.showAlerts,
      alerts: props.alerts,
      resolvedTheme: getTheme(),
    }),
    ({ showAlerts, alerts, resolvedTheme }) => {
      const map = getMap();
      if (!map) return;
      alertsLayer = swapLayer(
        map,
        alertsLayer,
        showAlerts ? buildAlertsLayer(alerts, resolvedTheme) : null
      );
      bringGroupToFront(stationLayer);
    }
  );
  createEffect(
    () => ({
      mode: props.mode,
      winterMap: props.winterMap,
      view: props.bandView,
      timeZone: props.location.timezone,
      resolved: getTheme(),
    }),
    (state) => {
      const map = getMap();
      if (!map) return;
      const nextLayer =
        state.mode === "bands"
          ? renderProbabilisticBandsLayer({ ...state, textTooltip })
          : state.mode === "shape"
            ? renderStormShapeLayer({
                winterMap: state.winterMap,
                resolved: state.resolved,
                textTooltip,
              })
            : null;
      winterLayer = swapLayer(map, winterLayer, nextLayer);
      bringGroupToFront(alertsLayer);
      bringGroupToFront(stationLayer);
    }
  );
}

export default function RadarMapInner(props: RadarMapInnerProps) {
  const theme = useTheme();
  let containerRef: HTMLDivElement | undefined;
  let mapInstance: L.Map | null = null;
  let baseTileLayer: L.TileLayer | null = null;
  let labelsTileLayer: L.TileLayer | null = null;
  let activeBasemapTheme: ResolvedTheme | null = null;
  let pendingView: { readonly location: LocationConfig; readonly zoom: number } | null = null;
  let rafId: number | null = null;
  let viewInitialized = false;
  const radarFrames = createLazyRadarLayerManager((degraded) =>
    props.onTileErrorChange?.(degraded)
  );

  createEffect(
    () => true,
    () => {
      if (!containerRef || mapInstance) return;
      const instance = L.map(containerRef, {
        center: [props.location.lat, props.location.lon],
        zoom: props.targetZoom,
        zoomControl: true,
        scrollWheelZoom: false,
        dragging: !props.isTouchDevice || props.panUnlocked,
      });

      // Sandwich radar & storm overlays between base geography and crisp road/city labels
      const labelsPane = instance.createPane(LABELS_PANE_NAME);
      labelsPane.style.zIndex = "450";
      labelsPane.style.pointerEvents = "none";

      activeBasemapTheme = theme.resolved();
      baseTileLayer = L.tileLayer(basemapBaseUrl(activeBasemapTheme), {
        attribution: "&copy; OpenStreetMap &copy; CARTO · NOAA / NWS",
        maxZoom: 15,
      }).addTo(instance);

      labelsTileLayer = L.tileLayer(basemapLabelsUrl(activeBasemapTheme), {
        pane: LABELS_PANE_NAME,
        maxZoom: 15,
      }).addTo(instance);

      mapInstance = instance;
      const unbindTouch = bindCooperativeTouchPan(
        containerRef,
        instance,
        () => props.isTouchDevice,
        () => props.panUnlocked
      );

      return () => {
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        rafId =
          pendingView =
          baseTileLayer =
          labelsTileLayer =
          activeBasemapTheme =
          mapInstance =
            null;
        viewInitialized = false;
        unbindTouch();
        radarFrames.reset(instance);
        instance.remove();
      };
    }
  );

  createEffect(
    () => ({ unlocked: props.panUnlocked, touch: props.isTouchDevice }),
    ({ unlocked, touch }) => {
      if (mapInstance)
        !touch || unlocked ? mapInstance.dragging.enable() : mapInstance.dragging.disable();
    }
  );

  createEffect(
    () => props.visible,
    (isVisible) => {
      if (isVisible === false || !mapInstance) return;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (!mapInstance) return;
        mapInstance.invalidateSize();
        if (pendingView) {
          const target = pendingView;
          pendingView = null;
          mapInstance.setView([target.location.lat, target.location.lon], target.zoom, {
            animate: false,
          });
        }
      });
    }
  );

  createEffect(
    () => theme.resolved(),
    (resolvedTheme) => {
      if (!baseTileLayer || !labelsTileLayer || activeBasemapTheme === resolvedTheme) return;
      activeBasemapTheme = resolvedTheme;
      baseTileLayer.setUrl(basemapBaseUrl(resolvedTheme));
      labelsTileLayer.setUrl(basemapLabelsUrl(resolvedTheme));
    }
  );

  createEffect(
    () => ({ location: props.location, zoom: props.targetZoom, seq: props.recenterSeq }),
    ({ location, zoom }) => {
      if (!mapInstance) return;
      if (!viewInitialized) {
        viewInitialized = true;
        return;
      }
      if (untrack(() => props.visible) === false) {
        pendingView = { location, zoom };
        return;
      }
      pendingView = null;
      mapInstance.setView([location.lat, location.lon], zoom, { animate: !prefersReducedMotion() });
    }
  );

  createEffect(
    () => props.convective?.nexradFrames ?? [],
    () => radarFrames.reset(mapInstance)
  );

  createEffect(
    () => ({
      frames: props.convective?.nexradFrames ?? [],
      layers: props.layers,
      isRadar: props.mode === "radar",
    }),
    ({ frames, layers, isRadar }) => {
      if (mapInstance) {
        radarFrames.sync(
          mapInstance,
          frames,
          layers.frameIndex,
          isRadar && layers.showRadar,
          layers.preloadAdjacent
        );
      }
    }
  );

  bindOverlayEffects(
    () => mapInstance,
    props,
    () => theme.resolved()
  );

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={`Interactive radar and storm map for ${props.location.name}, ${props.location.state}`}
      class="h-[58vh] min-h-[420px] w-full overflow-hidden bg-surface-sunken sm:h-[66vh]"
    />
  );
}
