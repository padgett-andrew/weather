import L from "leaflet";
import type { NexradFrame, RadarTileSource } from "@/lib/types/weather";
import { computeFramesToMount, formatRadarWmsTime } from "@/services/domain/convective-format";

export interface LazyRadarLayerManager {
  readonly reset: (map: L.Map | null) => void;
  readonly sync: (
    map: L.Map,
    frames: readonly NexradFrame[],
    activeIdx: number,
    show: boolean,
    preloadAdjacent: boolean
  ) => void;
}

interface LastSyncState {
  readonly map: L.Map;
  readonly frames: readonly NexradFrame[];
  readonly activeIdx: number;
  readonly show: boolean;
  readonly preloadAdjacent: boolean;
}

const ERROR_BURST_WINDOW_MS = 15_000;
const ERROR_BURST_THRESHOLD = 3;

function resolveFrameSource(frame: NexradFrame, sourceIdx: number): RadarTileSource | null {
  if (sourceIdx === 0) {
    return {
      url: frame.tileUrlTemplate,
      kind: frame.wmsLayers ? "wms" : "xyz",
      layers: frame.wmsLayers,
      timeMode: frame.wmsTimeMode,
    };
  }
  return frame.fallbackSources?.[sourceIdx - 1] ?? null;
}

function hasFallbackSource(frames: readonly NexradFrame[], nextSourceIdx: number): boolean {
  return frames.some((f) => (f.fallbackSources?.length ?? 0) >= nextSourceIdx);
}

function buildLeafletRadarLayer(
  frame: NexradFrame,
  source: RadarTileSource,
  opacity: number,
  zIndex: number,
  anchorNowMs: number
): L.TileLayer {
  if (source.kind === "wms" && source.layers) {
    const wmsTime = formatRadarWmsTime(frame.minutesAgo, source.timeMode ?? "point", anchorNowMs);
    const options: L.WMSOptions & { time?: string } = {
      layers: source.layers,
      format: "image/png",
      transparent: true,
      version: "1.1.1",
      opacity,
      zIndex,
    };
    if (wmsTime) options.time = wmsTime;
    return L.tileLayer.wms(source.url, options);
  }
  return L.tileLayer(source.url, { opacity, zIndex });
}

export function createLazyRadarLayerManager(
  onTileErrorChange: (degraded: boolean) => void
): LazyRadarLayerManager {
  let layers = new Map<number, L.TileLayer>();
  let generation = 0;
  let sourceIndex = 0;
  let sessionAnchorMs = 0;
  let consecutiveErrors = 0;
  let recentErrorTimes: number[] = [];
  let lastSync: LastSyncState | null = null;

  function clearMountedLayers(map: L.Map | null): void {
    generation += 1;
    for (const layer of layers.values()) {
      layer.off("tileload");
      layer.off("tileerror");
      if (map) map.removeLayer(layer);
    }
    layers = new Map();
    consecutiveErrors = 0;
    recentErrorTimes = [];
  }

  function ensureLayer(
    map: L.Map,
    frames: readonly NexradFrame[],
    idx: number,
    activeIdx: number,
    show: boolean
  ): void {
    if (layers.has(idx)) return;
    const frame = frames[idx];
    if (!frame) return;
    const source = resolveFrameSource(frame, sourceIndex);
    if (!source) return;
    const layerGen = generation;
    const opacity = show && idx === activeIdx ? 0.72 : 0;
    const layer = buildLeafletRadarLayer(frame, source, opacity, 200 + idx, sessionAnchorMs);

    layer.on("tileload", () => {
      if (layerGen !== generation) return;
      consecutiveErrors = 0;
      recentErrorTimes = [];
      onTileErrorChange(false);
    });
    layer.on("tileerror", () => {
      if (layerGen !== generation) return;
      const now = Date.now();
      consecutiveErrors += 1;
      recentErrorTimes = recentErrorTimes.filter((ts) => now - ts <= ERROR_BURST_WINDOW_MS);
      recentErrorTimes.push(now);
      if (consecutiveErrors >= 2 || recentErrorTimes.length >= ERROR_BURST_THRESHOLD) {
        const nextIdx = sourceIndex + 1;
        if (lastSync && hasFallbackSource(lastSync.frames, nextIdx)) {
          sourceIndex = nextIdx;
          clearMountedLayers(lastSync.map);
          syncLayers(
            lastSync.map,
            lastSync.frames,
            lastSync.activeIdx,
            lastSync.show,
            lastSync.preloadAdjacent
          );
          return;
        }
        onTileErrorChange(true);
      }
    });
    layer.addTo(map);
    layers.set(idx, layer);
  }

  function syncLayers(
    map: L.Map,
    frames: readonly NexradFrame[],
    activeIdx: number,
    show: boolean,
    preloadAdjacent: boolean
  ): void {
    lastSync = { map, frames, activeIdx, show, preloadAdjacent };
    if (frames.length === 0) return;
    if (layers.size === 0 || sessionAnchorMs === 0) {
      sessionAnchorMs = Date.now();
    }
    if (show) {
      for (const idx of computeFramesToMount(activeIdx, frames.length, preloadAdjacent)) {
        ensureLayer(map, frames, idx, activeIdx, show);
      }
    }
    for (const [idx, layer] of layers.entries()) {
      layer.setOpacity(show && idx === activeIdx ? 0.72 : 0);
    }
  }

  return {
    reset(map) {
      clearMountedLayers(map);
      sourceIndex = 0;
      sessionAnchorMs = 0;
      lastSync = null;
      onTileErrorChange(false);
    },
    sync(map, frames, activeIdx, show, preloadAdjacent) {
      syncLayers(map, frames, activeIdx, show, preloadAdjacent);
    },
  };
}

export function bindCooperativeTouchPan(
  el: HTMLElement,
  instance: L.Map,
  isTouchDevice: () => boolean,
  isPanUnlocked: () => boolean
): () => void {
  const onTouchStart = (e: TouchEvent) => {
    if (!isTouchDevice() || isPanUnlocked()) return;
    if (e.touches.length >= 2) instance.dragging.enable();
    else instance.dragging.disable();
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (!isTouchDevice() || isPanUnlocked()) return;
    if (e.touches.length < 2) instance.dragging.disable();
  };
  el.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
  el.addEventListener("touchend", onTouchEnd, { passive: true });
  el.addEventListener("touchcancel", onTouchEnd, { passive: true });
  return () => {
    el.removeEventListener("touchstart", onTouchStart, { capture: true });
    el.removeEventListener("touchend", onTouchEnd);
    el.removeEventListener("touchcancel", onTouchEnd);
  };
}
