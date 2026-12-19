type WebVitalName = "LCP" | "CLS" | "INP";
type WebVitalRating = "good" | "needs-improvement" | "poor";
type ClientErrorSource = "window" | "unhandledrejection" | "boundary";

interface TelemetryViewport {
  readonly width: number;
  readonly height: number;
}

interface ErrorTelemetryPayload {
  readonly type: "error";
  readonly source: ClientErrorSource;
  readonly panel?: string;
  readonly name: string;
  readonly message: string;
  readonly stack?: string;
  readonly path: string;
  readonly viewport?: TelemetryViewport;
}

interface VitalTelemetryPayload {
  readonly type: "vital";
  readonly name: WebVitalName;
  readonly value: number;
  readonly rating: WebVitalRating;
  readonly path: string;
  readonly viewport?: TelemetryViewport;
}

const TELEMETRY_ENDPOINT = "/api/telemetry";
const MAX_ERRORS_PER_SESSION = 15;
const MAX_MESSAGE_CHARS = 300;
const MAX_STACK_CHARS = 1200;

let sentErrorCount = 0;
const seenErrorKeys = new Set<string>();

function normalizePath(): string {
  if (typeof window === "undefined") return "/";
  const raw = window.location?.pathname || "/";
  const clean = raw.replace(/[^A-Za-z0-9/_-]/g, "").slice(0, 120);
  return clean.startsWith("/") ? clean : "/";
}

function readViewport(): TelemetryViewport | undefined {
  if (typeof window === "undefined") return undefined;
  const width = Math.round(window.innerWidth);
  const height = Math.round(window.innerHeight);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    return undefined;
  }
  return {
    width: Math.min(16384, width),
    height: Math.min(16384, height),
  };
}

function sanitizeText(raw: string, maxLen: number): string {
  // Strip query parameters from any URLs in error messages or stack traces (e.g. ?lat=&lon=)
  const withoutQueries = raw.replace(/\?[^\s)'"`]+/g, "");
  const trimmed = withoutQueries.trim();
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

export function classifyWebVitalRating(name: WebVitalName, value: number): WebVitalRating {
  if (name === "LCP") {
    if (value <= 2500) return "good";
    return value <= 4000 ? "needs-improvement" : "poor";
  }
  if (name === "CLS") {
    if (value <= 0.1) return "good";
    return value <= 0.25 ? "needs-improvement" : "poor";
  }
  if (value <= 200) return "good";
  return value <= 500 ? "needs-improvement" : "poor";
}

function sendBeaconPayload(payload: ErrorTelemetryPayload | VitalTelemetryPayload): void {
  if (typeof window === "undefined") return;
  try {
    const body = JSON.stringify(payload);
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      navigator.sendBeacon(TELEMETRY_ENDPOINT, blob);
      return;
    }
    if (typeof fetch === "function") {
      void fetch(TELEMETRY_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => undefined);
    }
  } catch {
    // Telemetry must never throw into app code
  }
}

export function reportClientError(
  err: unknown,
  options?: { readonly source?: ClientErrorSource; readonly panel?: string }
): void {
  if (sentErrorCount >= MAX_ERRORS_PER_SESSION) return;
  const source = options?.source ?? "window";
  const rawName = err instanceof Error && err.name ? err.name : "Error";
  const rawMessage = err instanceof Error ? err.message : String(err ?? "Unknown error");
  const name = sanitizeText(rawName, 80) || "Error";
  const message = sanitizeText(rawMessage, MAX_MESSAGE_CHARS) || "Unknown error";
  const panel = options?.panel ? sanitizeText(options.panel, 60) : undefined;
  const dedupeKey = `${source}:${panel ?? ""}:${name}:${message}`;
  if (seenErrorKeys.has(dedupeKey)) return;

  seenErrorKeys.add(dedupeKey);
  sentErrorCount += 1;

  const stack =
    err instanceof Error && typeof err.stack === "string"
      ? sanitizeText(err.stack, MAX_STACK_CHARS)
      : undefined;
  const viewport = readViewport();

  sendBeaconPayload({
    type: "error",
    source,
    ...(panel ? { panel } : {}),
    name,
    message,
    ...(stack ? { stack } : {}),
    path: normalizePath(),
    ...(viewport ? { viewport } : {}),
  });
}

function reportWebVital(name: WebVitalName, rawValue: number): void {
  if (!Number.isFinite(rawValue) || rawValue < 0) return;
  const value = name === "CLS" ? Number(rawValue.toFixed(4)) : Math.round(rawValue);
  const viewport = readViewport();
  sendBeaconPayload({
    type: "vital",
    name,
    value,
    rating: classifyWebVitalRating(name, value),
    path: normalizePath(),
    ...(viewport ? { viewport } : {}),
  });
}

interface LayoutShiftEntry extends PerformanceEntry {
  readonly value?: number;
  readonly hadRecentInput?: boolean;
}

interface EventTimingEntry extends PerformanceEntry {
  readonly interactionId?: number;
}

function observeWebVitals(): () => void {
  if (typeof window === "undefined" || typeof PerformanceObserver !== "function") {
    return () => undefined;
  }

  const supported = Array.isArray(PerformanceObserver.supportedEntryTypes)
    ? new Set(PerformanceObserver.supportedEntryTypes)
    : null;
  const observers: PerformanceObserver[] = [];

  let lcpValue: number | null = null;
  let lcpStopped = false;
  let clsMax = 0;
  let clsSessionValue = 0;
  let clsSessionStart = 0;
  let clsLastEnd = 0;
  let hasClsEntry = false;
  let inpMax: number | null = null;
  let flushed = false;

  const registerObserver = (
    entryType: string,
    opts: PerformanceObserverInit,
    onEntries: (entries: readonly PerformanceEntry[]) => void
  ): void => {
    if (supported && !supported.has(entryType)) return;
    try {
      const obs = new PerformanceObserver((list) => onEntries(list.getEntries()));
      obs.observe(opts);
      observers.push(obs);
    } catch {
      // Unsupported entry type or option in this browser
    }
  };

  registerObserver(
    "largest-contentful-paint",
    { type: "largest-contentful-paint", buffered: true },
    (entries) => {
      if (lcpStopped) return;
      const last = entries[entries.length - 1];
      if (last && Number.isFinite(last.startTime)) {
        lcpValue = last.startTime;
      }
    }
  );

  registerObserver("layout-shift", { type: "layout-shift", buffered: true }, (entries) => {
    for (const raw of entries) {
      const entry = raw as LayoutShiftEntry;
      if (
        entry.hadRecentInput ||
        typeof entry.value !== "number" ||
        !Number.isFinite(entry.value)
      ) {
        continue;
      }
      hasClsEntry = true;
      const withinGap = entry.startTime - clsLastEnd <= 1000;
      const withinWindow = entry.startTime - clsSessionStart <= 5000;
      if (clsSessionValue > 0 && withinGap && withinWindow) {
        clsSessionValue += entry.value;
      } else {
        clsSessionStart = entry.startTime;
        clsSessionValue = entry.value;
      }
      clsLastEnd = entry.startTime;
      if (clsSessionValue > clsMax) clsMax = clsSessionValue;
    }
  });

  registerObserver(
    "event",
    { type: "event", buffered: true, durationThreshold: 40 } as PerformanceObserverInit,
    (entries) => {
      for (const raw of entries) {
        const entry = raw as EventTimingEntry;
        if (typeof entry.interactionId === "number" && entry.interactionId > 0) {
          if (inpMax === null || entry.duration > inpMax) {
            inpMax = entry.duration;
          }
        }
      }
    }
  );

  const stopLcp = () => {
    lcpStopped = true;
  };

  const flushVitals = () => {
    if (flushed) return;
    flushed = true;
    for (const obs of observers) obs.disconnect();
    if (lcpValue !== null) reportWebVital("LCP", lcpValue);
    if (hasClsEntry) reportWebVital("CLS", clsMax);
    if (inpMax !== null) reportWebVital("INP", inpMax);
  };

  const onVisibilityChange = () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      flushVitals();
    }
  };

  window.addEventListener("pointerdown", stopLcp, { once: true, capture: true, passive: true });
  window.addEventListener("keydown", stopLcp, { once: true, capture: true, passive: true });
  window.addEventListener("pagehide", flushVitals, { once: true });
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  return () => {
    for (const obs of observers) obs.disconnect();
    window.removeEventListener("pointerdown", stopLcp, { capture: true });
    window.removeEventListener("keydown", stopLcp, { capture: true });
    window.removeEventListener("pagehide", flushVitals);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
  };
}

export function initClientTelemetry(): () => void {
  if (typeof window === "undefined") return () => undefined;

  const onError = (event: ErrorEvent) => {
    reportClientError(event.error ?? new Error(event.message || "Uncaught error"), {
      source: "window",
    });
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    reportClientError(event.reason, { source: "unhandledrejection" });
  };

  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  const stopVitals = observeWebVitals();

  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
    stopVitals();
  };
}

export function resetTelemetryStateForTests(): void {
  sentErrorCount = 0;
  seenErrorKeys.clear();
}
