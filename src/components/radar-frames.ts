import L from "leaflet";
import type { NexradFrame } from "@/lib/types/weather";
import { computeFramesToMount } from "@/services/domain/convective-format";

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

const ERROR_BURST_WINDOW_MS = 15_000;
const ERROR_BURST_THRESHOLD = 3;

export function createLazyRadarLayerManager(
  onTileErrorChange: (degraded: boolean) => void
): LazyRadarLayerManager {
  let layers = new Map<number, L.TileLayer>();
  let generation = 0;
  let consecutiveErrors = 0;
  let recentErrorTimes: number[] = [];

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
    const layerGen = generation;
    const layer = L.tileLayer(frame.tileUrlTemplate, {
      opacity: show && idx === activeIdx ? 0.72 : 0,
      zIndex: 200 + idx,
    });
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
        onTileErrorChange(true);
      }
    });
    layer.addTo(map);
    layers.set(idx, layer);
  }

  return {
    reset(map) {
      generation += 1;
      for (const layer of layers.values()) {
        layer.off();
        if (map) map.removeLayer(layer);
      }
      layers = new Map();
      consecutiveErrors = 0;
      recentErrorTimes = [];
      onTileErrorChange(false);
    },
    sync(map, frames, activeIdx, show, preloadAdjacent) {
      if (frames.length === 0) return;
      if (show) {
        for (const idx of computeFramesToMount(activeIdx, frames.length, preloadAdjacent)) {
          ensureLayer(map, frames, idx, activeIdx, show);
        }
      }
      for (const [idx, layer] of layers.entries()) {
        layer.setOpacity(show && idx === activeIdx ? 0.72 : 0);
      }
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
