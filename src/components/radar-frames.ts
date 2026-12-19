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

export function createLazyRadarLayerManager(
  onTileErrorChange: (degraded: boolean) => void
): LazyRadarLayerManager {
  let layers = new Map<number, L.TileLayer>();
  let loadedCount = 0;
  let errorCount = 0;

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
    const layer = L.tileLayer(frame.tileUrlTemplate, {
      opacity: show && idx === activeIdx ? 0.72 : 0,
      zIndex: 200 + idx,
    });
    layer.on("tileload", () => {
      loadedCount += 1;
      onTileErrorChange(false);
    });
    layer.on("tileerror", () => {
      errorCount += 1;
      if (errorCount >= 2 && loadedCount === 0) {
        onTileErrorChange(true);
      }
    });
    layer.addTo(map);
    layers.set(idx, layer);
  }

  return {
    reset(map) {
      if (map) {
        for (const layer of layers.values()) map.removeLayer(layer);
      }
      layers = new Map();
      loadedCount = 0;
      errorCount = 0;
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
  el.addEventListener("touchstart", onTouchStart, { passive: true });
  el.addEventListener("touchend", onTouchEnd, { passive: true });
  el.addEventListener("touchcancel", onTouchEnd, { passive: true });
  return () => {
    el.removeEventListener("touchstart", onTouchStart);
    el.removeEventListener("touchend", onTouchEnd);
    el.removeEventListener("touchcancel", onTouchEnd);
  };
}
