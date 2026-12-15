import { createEffect, createSignal, untrack } from "solid-js";

const MIN_CHART_WIDTH_PX = 200;
const RESIZE_NOISE_THRESHOLD_PX = 4;
const TOUCH_SLOP_PX = 8;

export type TouchAxisLock = "pending" | "horizontal" | "vertical";

interface TouchGestureSession {
  pointerId: number;
  startX: number;
  startY: number;
  axis: TouchAxisLock;
  prevIdx: number | null;
  wasPinned: boolean;
}

/**
 * Observes a chart container's rendered CSS width so SVG viewBoxes render at
 * 1:1 CSS pixels across mobile and desktop viewports, keeping axis labels crisp.
 */
export function createChartWidth(defaultWidth = 350) {
  const [width, setWidth] = createSignal(defaultWidth);
  const [el, setEl] = createSignal<HTMLDivElement | null>(null);

  createEffect(
    () => el(),
    (node) => {
      if (!node || typeof window === "undefined") return;

      const applyWidth = (rawWidth: number) => {
        if (!Number.isFinite(rawWidth) || rawWidth < MIN_CHART_WIDTH_PX) return;
        const next = Math.round(rawWidth);
        setWidth((current) =>
          Math.abs(next - current) < RESIZE_NOISE_THRESHOLD_PX ? current : next
        );
      };

      applyWidth(node.getBoundingClientRect().width);
      if (typeof ResizeObserver === "undefined") return;

      let rafId: number | null = null;
      let pendingWidth: number | null = null;

      const scheduleWidth = (rawWidth: number) => {
        pendingWidth = rawWidth;
        if (typeof window.requestAnimationFrame !== "function") {
          applyWidth(rawWidth);
          return;
        }
        if (rafId !== null) return;
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          const next = pendingWidth;
          pendingWidth = null;
          if (next !== null) applyWidth(next);
        });
      };

      const ro = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (entry) scheduleWidth(entry.contentRect.width);
      });
      ro.observe(node);

      return () => {
        ro.disconnect();
        if (rafId !== null && typeof window.cancelAnimationFrame === "function") {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        pendingWidth = null;
      };
    }
  );

  return {
    ref: (node: HTMLDivElement) => setEl(node),
    element: el,
    width,
    isCompact: () => width() < 460,
  };
}

export function classifyTouchScrubAxis(
  startX: number,
  startY: number,
  clientX: number,
  clientY: number,
  slopPx = TOUCH_SLOP_PX
): TouchAxisLock {
  const dx = clientX - startX;
  const dy = clientY - startY;
  if (Math.hypot(dx, dy) < slopPx) return "pending";
  return Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
}

/**
 * Shared pointer/touch state machine for interactive SVG charts:
 * - Mouse hovers live and clears on pointerleave.
 * - Touch uses touch-pan-y so vertical scrolling is never trapped.
 * - Horizontal touch drag scrubs and pins on lift; tapping pins/unpins.
 */
export function createChartTouchScrub(options: {
  container: () => HTMLElement | null;
  resolveIndex: (clientX: number, rect: DOMRect) => number | null;
  width?: () => number;
}) {
  const [hoverIdx, setHoverIdx] = createSignal<number | null>(null);
  const [pinned, setPinned] = createSignal(false);
  let gesture: TouchGestureSession | null = null;
  let cachedRect: DOMRect | null = null;
  let cachedRectTarget: SVGSVGElement | null = null;
  let cachedRectWidth: number | undefined;

  const clearCachedRect = () => {
    cachedRect = null;
    cachedRectTarget = null;
    cachedRectWidth = undefined;
  };

  const readCurrentWidth = () => (options.width ? untrack(options.width) : undefined);

  const captureRect = (target: SVGSVGElement): DOMRect => {
    const rect = target.getBoundingClientRect();
    cachedRect = rect;
    cachedRectTarget = target;
    cachedRectWidth = readCurrentWidth();
    return rect;
  };

  const getCachedRect = (target: SVGSVGElement): DOMRect => {
    const curWidth = readCurrentWidth();
    if (
      cachedRect !== null &&
      cachedRectTarget === target &&
      cachedRectWidth === curWidth
    ) {
      return cachedRect;
    }
    return captureRect(target);
  };

  const clear = () => {
    gesture = null;
    clearCachedRect();
    setPinned(false);
    setHoverIdx(null);
  };

  if (options.width) {
    const widthAccessor = options.width;
    createEffect(
      () => widthAccessor(),
      () => {
        clearCachedRect();
      }
    );
  }

  createEffect(
    () => pinned(),
    (isPinned) => {
      if (!isPinned || typeof document === "undefined") return;
      const onOutsidePointerDown = (e: PointerEvent) => {
        const node = options.container();
        if (node && !node.contains(e.target as Node)) {
          setPinned(false);
          setHoverIdx(null);
        }
      };
      document.addEventListener("pointerdown", onOutsidePointerDown);
      return () => {
        document.removeEventListener("pointerdown", onOutsidePointerDown);
      };
    }
  );

  const onPointerEnter = (e: PointerEvent & { currentTarget: SVGSVGElement }) => {
    if (e.pointerType === "mouse") captureRect(e.currentTarget);
  };

  const onPointerDown = (e: PointerEvent & { currentTarget: SVGSVGElement }) => {
    const rect = captureRect(e.currentTarget);
    if (e.pointerType === "mouse") {
      const idx = options.resolveIndex(e.clientX, rect);
      if (idx !== null) {
        setPinned(false);
        setHoverIdx(idx);
      }
      return;
    }
    gesture = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      axis: "pending",
      prevIdx: hoverIdx(),
      wasPinned: pinned(),
    };
  };

  const onPointerMove = (e: PointerEvent & { currentTarget: SVGSVGElement }) => {
    if (e.pointerType === "mouse") {
      const idx = options.resolveIndex(e.clientX, getCachedRect(e.currentTarget));
      if (idx !== null) {
        setPinned(false);
        setHoverIdx(idx);
      }
      return;
    }
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    if (gesture.axis === "pending") {
      const nextAxis = classifyTouchScrubAxis(
        gesture.startX,
        gesture.startY,
        e.clientX,
        e.clientY
      );
      if (nextAxis === "pending") return;
      gesture.axis = nextAxis;
      if (nextAxis === "horizontal") {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore if unsupported
        }
      }
    }
    if (gesture.axis === "horizontal") {
      const idx = options.resolveIndex(e.clientX, getCachedRect(e.currentTarget));
      if (idx !== null) {
        setPinned(true);
        setHoverIdx(idx);
      }
    }
  };

  const onPointerUp = (e: PointerEvent & { currentTarget: SVGSVGElement }) => {
    if (e.pointerType === "mouse") return;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    const finished = gesture;
    gesture = null;
    if (finished.axis === "pending") {
      const idx = options.resolveIndex(e.clientX, getCachedRect(e.currentTarget));
      clearCachedRect();
      if (idx === null) return;
      if (finished.wasPinned && finished.prevIdx === idx) {
        setPinned(false);
        setHoverIdx(null);
      } else {
        setPinned(true);
        setHoverIdx(idx);
      }
      return;
    }
    clearCachedRect();
  };

  const onPointerCancel = (e: PointerEvent) => {
    if (gesture && gesture.pointerId === e.pointerId) gesture = null;
    clearCachedRect();
  };

  const onPointerLeave = (e: PointerEvent) => {
    clearCachedRect();
    if (e.pointerType !== "mouse") return;
    if (!pinned()) setHoverIdx(null);
  };

  return {
    hoverIdx,
    pinned,
    clear,
    handlers: {
      onPointerEnter,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onPointerLeave,
    },
  };
}

/**
 * Selects evenly spaced X-axis tick indices that fit comfortably in `plotW`
 * without letting the final right-aligned label collide with the penultimate tick.
 */
export function computeXTickIndices(n: number, plotW: number, minSpacingPx = 76): number[] {
  if (n <= 0) return [];
  if (n === 1) return [0];
  const maxTicks = Math.max(2, Math.min(7, Math.floor(plotW / minSpacingPx) + 1));
  if (n <= maxTicks) return Array.from({ length: n }, (_, i) => i);

  const step = Math.ceil((n - 1) / (maxTicks - 1));
  const out: number[] = [];
  for (let i = 0; i < n; i += step) out.push(i);

  const lastIdx = n - 1;
  while (out.length > 1) {
    const prevIdx = out[out.length - 1]!;
    if (prevIdx === lastIdx) break;
    const gapPx = ((lastIdx - prevIdx) / (n - 1)) * plotW;
    if (gapPx < minSpacingPx * 0.95) {
      out.pop();
    } else {
      break;
    }
  }
  if (out[out.length - 1] !== lastIdx) out.push(lastIdx);
  return out;
}

export function formatChartTick(v: number, min: number, max: number, yUnit?: string): string {
  const step = Math.abs(max - min) / 4;
  let decimals = 0;
  if (step < 0.02) decimals = 3;
  else if (step < 0.3) decimals = 2;
  else if (step < 2) decimals = 1;
  const rounded = decimals === 0 ? Math.round(v) : Number(v.toFixed(decimals));
  return `${rounded}${yUnit ?? ""}`;
}

export function buildChartLinePath(
  values: readonly (number | null)[],
  xAt: (i: number) => number,
  yAt: (v: number) => number
): string {
  let d = "";
  let penDown = false;
  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      penDown = false;
      return;
    }
    const x = xAt(i).toFixed(1);
    const y = yAt(v).toFixed(1);
    d += penDown ? ` L ${x} ${y}` : ` M ${x} ${y}`;
    penDown = true;
  });
  return d.trim();
}

export function buildChartAreaPath(
  values: readonly (number | null)[],
  xAt: (i: number) => number,
  yAt: (v: number) => number,
  baseY: number
): string {
  const line = buildChartLinePath(values, xAt, yAt);
  if (!line) return "";
  let first = -1;
  let last = -1;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) {
      if (first === -1) first = i;
      last = i;
    }
  }
  if (first === -1) return "";
  const base = baseY.toFixed(1);
  return `${line} L ${xAt(last).toFixed(1)} ${base} L ${xAt(first).toFixed(1)} ${base} Z`;
}

export function buildChartBandPath(
  labelCount: number,
  lower: readonly (number | null)[],
  upper: readonly (number | null)[],
  xAt: (i: number) => number,
  yAt: (v: number) => number
): string {
  const pts: Array<{ i: number; lo: number; hi: number }> = [];
  for (let i = 0; i < labelCount; i++) {
    const lo = lower[i];
    const hi = upper[i];
    if (typeof lo === "number" && typeof hi === "number" && Number.isFinite(lo) && Number.isFinite(hi)) {
      pts.push({ i, lo, hi });
    }
  }
  if (pts.length < 2) return "";
  const top = pts
    .map((p, idx) => `${idx === 0 ? "M" : "L"} ${xAt(p.i).toFixed(1)} ${yAt(p.hi).toFixed(1)}`)
    .join(" ");
  const bottom = [...pts]
    .reverse()
    .map((p) => `L ${xAt(p.i).toFixed(1)} ${yAt(p.lo).toFixed(1)}`)
    .join(" ");
  return `${top} ${bottom} Z`;
}
