import { createEffect, createSignal, untrack } from "solid-js";
import type { LocationConfig } from "@/lib/config/locations";
import type {
  ConvectiveApiResponse,
  WinterMapApiResponse,
  WpcStormDay,
} from "@/lib/types/dashboard";
import type { ActiveAlert, WinterRealitySummary } from "@/lib/types/weather";
import {
  getAvailablePwpfDays,
  hasActiveWinterMapModes,
  pickDefaultBandThreshold,
  type RadarMapMode,
  resolveEffectiveDay,
  type WinterBandThreshold,
  type WinterBandView,
} from "./radar-winter-helpers";

export interface MapModeRequest {
  readonly mode: RadarMapMode;
  readonly seq: number;
}

export interface RadarStateInput {
  readonly location: LocationConfig;
  readonly convective: ConvectiveApiResponse | null;
  readonly alerts: readonly ActiveAlert[];
  readonly visible?: boolean;
  readonly winterMap?: WinterMapApiResponse | null;
  readonly winterSummary?: WinterRealitySummary | null;
  readonly preferredMode?: RadarMapMode | null;
  readonly preferredModeRequest?: MapModeRequest | null;
}

const BASE_THRESHOLDS: readonly [WinterBandThreshold, string][] = [
  ["snow4", '4"+'],
  ["snow8", '8"+'],
  ["snow12", '12"+'],
  ["wso", "Storm Risk"],
];

export function useRadarState(props: RadarStateInput) {
  const frames = () => props.convective?.nexradFrames ?? [];
  const winterMap = () => props.winterMap ?? null;
  const initialMode =
    untrack(() => props.preferredModeRequest?.mode ?? props.preferredMode) ?? "radar";

  const [mode, setMode] = createSignal<RadarMapMode>(initialMode);
  const [mapView, setMapView] = createSignal({
    regional: initialMode !== "radar",
    recenterSeq: 0,
    panUnlocked: false,
  });
  const [winterControls, setWinterControls] = createSignal({
    threshold: "snow4" as WinterBandThreshold,
    day: 1 as WpcStormDay,
    thresholdPinned: false,
    dayPinned: false,
    showGrid: true,
  });
  const [radarState, setRadarState] = createSignal({
    frameIndex: 10,
    playing: false,
    fastSpeed: false,
    preloadAdjacent: false,
    showRadar: true,
    showSpc: true,
    showAlerts: true,
    tileDegraded: false,
  });

  const hasWinterModes = () =>
    hasActiveWinterMapModes({
      winterMap: winterMap(),
      alerts: props.alerts,
      winterSummary: props.winterSummary,
    }) ||
    props.preferredMode === "bands" ||
    props.preferredMode === "shape" ||
    props.preferredModeRequest?.mode === "bands" ||
    props.preferredModeRequest?.mode === "shape";

  createEffect(
    () => props.preferredModeRequest,
    (req) => {
      if (req) setMode(req.mode);
    }
  );
  createEffect(
    () => props.preferredMode,
    (preferred) => {
      if (preferred) setMode(preferred);
    }
  );
  createEffect(
    () => hasWinterModes(),
    (available) => {
      if (!available && mode() !== "radar") setMode("radar");
    }
  );
  createEffect(
    () => mode(),
    (activeMode) => {
      if (activeMode !== "radar") setRadarState((prev) => ({ ...prev, playing: false }));
      setMapView((prev) => ({ ...prev, regional: activeMode !== "radar" }));
    }
  );

  createEffect(
    () => ({ locationId: props.location.id, map: winterMap() }),
    ({ map }, prev) => {
      const locationChanged = Boolean(prev && prev.locationId !== props.location.id);
      setWinterControls((state) => {
        const thresholdPinned = locationChanged ? false : state.thresholdPinned;
        const dayPinned = locationChanged ? false : state.dayPinned;
        const threshold = map && !thresholdPinned ? pickDefaultBandThreshold(map) : state.threshold;
        const day = map && !dayPinned && map.activePwpfDay ? map.activePwpfDay : state.day;
        return { ...state, thresholdPinned, dayPinned, threshold, day };
      });
    }
  );

  createEffect(
    () => ({
      active: radarState().playing && mode() === "radar" && props.visible !== false,
      frameCount: frames().length,
      intervalMs: radarState().fastSpeed ? 360 : 650,
    }),
    ({ active, frameCount, intervalMs }) => {
      if (props.visible === false) setRadarState((prev) => ({ ...prev, playing: false }));
      if (!active || frameCount === 0) return;
      const timerId = window.setInterval(
        () =>
          setRadarState((prev) => ({ ...prev, frameIndex: (prev.frameIndex + 1) % frameCount })),
        intervalMs
      );
      return () => window.clearInterval(timerId);
    }
  );

  const availableDays = () => getAvailablePwpfDays(winterMap(), winterControls().threshold);
  const bandView = (): WinterBandView => ({
    threshold: winterControls().threshold,
    day: resolveEffectiveDay(winterMap(), availableDays(), winterControls().day),
    showGrid: winterControls().showGrid,
  });

  const bandButtons = () => {
    const map = winterMap();
    const hasIce = (map?.pwpfBands ?? []).some((band) => band.threshold === "ice025");
    const hasGrid = (map?.regionalGrid ?? []).some((pt) => (pt.snow96hIn ?? 0) >= 0.5);
    const thresholds = hasIce
      ? [...BASE_THRESHOLDS.slice(0, 3), ["ice025", '0.25"+ ice'] as const, BASE_THRESHOLDS[3]!]
      : BASE_THRESHOLDS;
    const buttons: { label: string; active: boolean; onClick: () => void; sep?: boolean }[] =
      thresholds.map(([value, label]) => ({
        label,
        active: winterControls().threshold === value,
        onClick: () =>
          setWinterControls((state) => ({ ...state, threshold: value, thresholdPinned: true })),
      }));
    const days = availableDays();
    for (let i = 0; days.length > 1 && i < days.length; i++) {
      const day = days[i]!;
      buttons.push({
        label: `Day ${day}`,
        active: bandView().day === day,
        onClick: () => setWinterControls((state) => ({ ...state, day, dayPinned: true })),
        sep: i === 0,
      });
    }
    if (hasGrid) {
      buttons.push({
        label: "Totals",
        active: winterControls().showGrid,
        onClick: () => setWinterControls((state) => ({ ...state, showGrid: !state.showGrid })),
      });
    }
    return buttons;
  };

  const safeFrameIndex = () =>
    frames().length > 0 ? Math.min(radarState().frameIndex, frames().length - 1) : 0;

  return {
    frames,
    winterMap,
    hasWinterModes,
    mode,
    setMode,
    mapView,
    setMapView,
    radarState,
    setRadarState,
    bandView,
    bandButtons,
    safeFrameIndex,
  };
}
