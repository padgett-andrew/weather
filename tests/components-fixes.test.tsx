// @vitest-environment jsdom
import { ThemeProvider } from "@apadgett/design/solid";
import { render } from "@solidjs/web";
import L from "leaflet";
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppHeader } from "@/components/AppHeader";
import { WeatherSvgChart } from "@/components/charts/SvgCharts";
import { DashboardClient } from "@/components/DashboardClient";
import { ForecastGraphs } from "@/components/ForecastGraphs";
import { LocationSheet } from "@/components/LocationSheet";
import { PanelErrorBoundary } from "@/components/PanelErrorBoundary";
import { bindCooperativeTouchPan, createLazyRadarLayerManager } from "@/components/radar-frames";
import { TodayHeroCard } from "@/components/TodayHeroCard";
import { type LocationConfig, MINNEAPOLIS_LOCATION } from "@/lib/config/locations";
import { initClientTelemetry, resetTelemetryStateForTests } from "@/lib/telemetry";
import type { DailyForecastPoint, HourlyForecastPoint, NexradFrame } from "@/lib/types/weather";
import { buildWeatherNuanceSnapshot } from "@/services/domain/nuance-synthesis";

class MockResizeObserver {
  private readonly cb: ResizeObserverCallback;
  constructor(cb: ResizeObserverCallback) {
    this.cb = cb;
  }
  observe(target: Element): void {
    this.cb(
      [
        {
          target,
          contentRect: { width: 480, height: 230 } as DOMRectReadOnly,
        } as ResizeObserverEntry,
      ],
      this as unknown as ResizeObserver
    );
  }
  unobserve(): void {}
  disconnect(): void {}
}

let disposers: (() => void)[] = [];
let containers: HTMLElement[] = [];

function mount(view: () => unknown): HTMLElement {
  const el = document.createElement("div");
  document.body.appendChild(el);
  containers.push(el);
  const dispose = render(view as () => ReturnType<typeof AppHeader>, el);
  disposers.push(dispose);
  return el;
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("v1.7 primitives, WCAG fixes, chart/radar/sheet polish & client telemetry (jsdom)", () => {
  beforeEach(() => {
    resetTelemetryStateForTests();
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    for (const d of disposers) d();
    disposers = [];
    for (const c of containers) c.remove();
    containers = [];
    window.history.replaceState(null, "", "/");
    window.localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("clears out-of-bounds hoverIdx when WeatherSvgChart series shrinks and renders ChartLiveRegion", async () => {
    const [labels, setLabels] = createSignal(Array.from({ length: 30 }, (_, i) => `H${i}`));
    const [values, setValues] = createSignal(Array.from({ length: 30 }, (_, i) => 40 + i));

    const root = mount(() => (
      <WeatherSvgChart
        ariaLabel="Shrinkable chart"
        labels={labels()}
        yUnit="°"
        series={[{ id: "t", label: "Temp", color: "#dfb267", values: values() }]}
      />
    ));
    await flush();

    const svg = root.querySelector('svg[role="img"]')!;
    const live = root.querySelector('[role="status"][aria-live="polite"]')!;
    expect(svg.getAttribute("tabindex")).toBe("0");
    expect(svg.getAttribute("aria-roledescription")).toBe("interactive chart");
    expect(live).not.toBeNull();

    // Jump to last index (29) using End key
    svg.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    await flush();
    expect(live.textContent).toContain("H29");
    expect(svg.querySelector('line[stroke="var(--pd-color-chart-crosshair)"]')).not.toBeNull();

    // Shrink series from 30 -> 10 points (like 48h -> day)
    setLabels(Array.from({ length: 10 }, (_, i) => `D${i}`));
    setValues(Array.from({ length: 10 }, (_, i) => 50 + i));
    await flush();

    // Out-of-bounds index 29 is cleared so crosshair and announcement do not read undefined
    expect(svg.querySelector('line[stroke="var(--pd-color-chart-crosshair)"]')).toBeNull();
    expect(live.textContent).toBe("");
  });

  it("satisfies WCAG label-content-name-mismatch on AppHeader location button and TodayHeroCard precip ring", async () => {
    const root = mount(() => (
      <ThemeProvider storageKey="test:theme" defaultPreference="dark" fallbackTheme="dark">
        <AppHeader
          activeTab="today"
          onSelectTab={vi.fn()}
          activeLocation={MINNEAPOLIS_LOCATION}
          onOpenLocations={vi.fn()}
          onRefresh={vi.fn()}
          loading={false}
        />
        <TodayHeroCard
          location={MINNEAPOLIS_LOCATION}
          observations={null}
          forecast={null}
          nuance={{
            ...buildWeatherNuanceSnapshot({
              observations: null,
              forecast: null,
              ensemble: null,
              models: null,
              climate: null,
              now: new Date("2026-12-19T18:00:00Z"),
            }),
            agreementPct: 53,
          }}
          now={new Date("2026-12-19T18:00:00Z")}
          loading={false}
          onExplainPop={vi.fn()}
          onExplainDewPoint={vi.fn()}
          onExplainModels={vi.fn()}
        />
      </ThemeProvider>
    ));
    await flush();

    const locBtn = root.querySelector('button[aria-label*="Change location"]');
    expect(locBtn?.getAttribute("aria-label")).toBe("Minneapolis, MN — Change location");
    expect(locBtn?.textContent).toContain("Minneapolis, MN");

    const ringBtn = root.querySelector('button[aria-label*="explain precipitation agreement"]');
    expect(ringBtn?.getAttribute("aria-label")).toBe(
      "53% 24h precip — explain precipitation agreement"
    );
    expect(ringBtn?.textContent).toContain("53%");
    expect(ringBtn?.textContent).toContain("24h precip");
  });

  it("supports ArrowLeft/ArrowRight/Home/End and roving tabindex on ForecastGraphs metric tablist", async () => {
    const day: DailyForecastPoint = {
      date: "2026-12-19",
      weatherCode: 0,
      tempMaxF: 35,
      tempMinF: 20,
      feelsLikeMaxF: 28,
      feelsLikeMinF: 12,
      precipProbMaxPct: 20,
      precipSumIn: 0,
      snowfallSumIn: 0,
      windMaxMph: 10,
      windGustMaxMph: 18,
      windDirDominantDeg: 300,
      uvIndexMax: 2,
      cloudCoverMeanPct: 30,
      sunrise: "2026-12-19T07:48",
      sunset: "2026-12-19T16:33",
    };
    const hourly: HourlyForecastPoint[] = [
      {
        validTime: "2026-12-19T12:00",
        date: "2026-12-19",
        tempF: 30,
        feelsLikeF: 24,
        dewpointF: 18,
        humidityPct: 60,
        precipProbPct: 20,
        precipIn: 0,
        snowfallIn: 0,
        weatherCode: 0,
        cloudCoverPct: 30,
        windMph: 10,
        windGustMph: 18,
        windDirDeg: 300,
        isDay: true,
      },
    ];

    const root = mount(() => (
      <ThemeProvider storageKey="test:theme" defaultPreference="dark" fallbackTheme="dark">
        <ForecastGraphs
          selectedDay={day}
          selectedDayIndex={0}
          todayIsoDate="2026-12-19"
          hourly={hourly}
          timezone="America/Chicago"
          now={new Date("2026-12-19T18:00:00Z")}
        />
      </ThemeProvider>
    ));
    await flush();

    const tabs = Array.from(root.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    expect(tabs).toHaveLength(4);
    expect(tabs.map((t) => t.getAttribute("tabindex"))).toEqual(["0", "-1", "-1", "-1"]);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

    tabs[0]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await flush();
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs.map((t) => t.getAttribute("tabindex"))).toEqual(["-1", "0", "-1", "-1"]);

    tabs[1]?.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    await flush();
    expect(tabs[3]?.getAttribute("aria-selected")).toBe("true");

    tabs[3]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    await flush();
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("true");

    tabs[2]?.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    await flush();
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("resets LocationSheet query and results on close without firing a redundant search fetch on reopen", async () => {
    vi.useFakeTimers();
    const searchUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith("/api/location/search")) {
        searchUrls.push(url);
        return Response.json({
          results: [
            {
              id: "1",
              name: "Portland",
              state: "Maine",
              county: "Cumberland",
              lat: 43.6591,
              lon: -70.2568,
              timezone: "America/New_York",
            },
          ],
        });
      }
      return Response.json({ cities: [], previews: [] });
    });
    const [open, setOpen] = createSignal(true);

    mount(() => (
      <LocationSheet
        open={open()}
        onClose={() => setOpen(false)}
        activeLocation={MINNEAPOLIS_LOCATION}
        favorites={[MINNEAPOLIS_LOCATION]}
        onSelectLocation={vi.fn()}
        onToggleFavorite={vi.fn()}
      />
    ));
    await flush();

    const input = document.body.querySelector(
      'input[aria-label="Search cities"]'
    ) as HTMLInputElement;
    input.value = "Portland, ME";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.advanceTimersByTimeAsync(300);
    await flush();
    expect(searchUrls).toHaveLength(1);
    expect(document.body.textContent).toContain("Portland, Maine");

    // Close and reopen sheet
    setOpen(false);
    await flush();
    setOpen(true);
    await vi.advanceTimersByTimeAsync(300);
    await flush();

    const reopenedInput = document.body.querySelector(
      'input[aria-label="Search cities"]'
    ) as HTMLInputElement;
    expect(reopenedInput.value).toBe("");
    expect(document.body.textContent).not.toContain("Portland, Maine");
    expect(searchUrls).toHaveLength(1);
  });

  it("waits for /api/location/resolve on shared URL coords before firing weather fetches and renders SkipLink", async () => {
    window.history.replaceState(null, "", "/?lat=39.7392&lon=-104.9903&tab=today");
    const denver: LocationConfig = {
      id: "denver-co",
      name: "Denver",
      state: "CO",
      lat: 39.7392,
      lon: -104.9903,
      timezone: "America/Denver",
      nwsOffice: "BOU",
      nwsGridX: 62,
      nwsGridY: 60,
      nexradSite: "KFTG",
      stations: [{ id: "KDEN", name: "Denver Intl", lat: 39.86, lon: -104.67, role: "primary" }],
    };

    let resolveLocationReq!: (res: Response) => void;
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.startsWith("/api/location/resolve")) {
        return new Promise<Response>((resolve) => {
          resolveLocationReq = resolve;
        });
      }
      return Promise.resolve(new Response("stub", { status: 503 }));
    });

    const root = mount(() => (
      <ThemeProvider storageKey="test:theme" defaultPreference="dark" fallbackTheme="dark">
        <DashboardClient />
      </ThemeProvider>
    ));
    await flush();

    const skip = root.querySelector('a[href="#main-content"]');
    expect(skip?.textContent).toBe("Skip to main content");
    expect(requestedUrls).toEqual(["/api/location/resolve?lat=39.7392&lon=-104.9903"]);

    resolveLocationReq(Response.json({ location: denver }));
    await new Promise((r) => setTimeout(r, 0));
    await flush();

    const weatherCalls = requestedUrls.filter((u) => u.startsWith("/api/weather/"));
    expect(weatherCalls.length).toBeGreaterThan(0);
    expect(weatherCalls.every((u) => u.includes("lat=39.7392"))).toBe(true);
    expect(weatherCalls.some((u) => u.includes("lat=44.9778"))).toBe(false);
  });

  it("guards stale radar tile listeners on reset, detects mid-session error bursts, and captures touchstart", () => {
    type Listener = () => void;
    type FakeLayer = {
      listeners: Map<string, Listener[]>;
      on: (evt: string, fn: Listener) => FakeLayer;
      off: ReturnType<typeof vi.fn>;
      setOpacity: ReturnType<typeof vi.fn>;
      addTo: ReturnType<typeof vi.fn>;
      emit: (evt: string) => void;
    };
    const createdLayers: FakeLayer[] = [];

    vi.spyOn(L, "tileLayer").mockImplementation(() => {
      const listeners = new Map<string, Listener[]>();
      const layer = {
        listeners,
        on(evt: string, fn: Listener) {
          const list = listeners.get(evt) ?? [];
          list.push(fn);
          listeners.set(evt, list);
          return layer;
        },
        off: vi.fn(() => {
          listeners.clear();
          return layer;
        }),
        setOpacity: vi.fn(() => layer),
        addTo: vi.fn(() => layer),
        emit(evt: string) {
          for (const fn of listeners.get(evt) ?? []) fn();
        },
      };
      createdLayers.push(layer);
      return layer as unknown as L.TileLayer;
    });

    const map = { removeLayer: vi.fn(), dragging: { enable: vi.fn(), disable: vi.fn() } };
    const states: boolean[] = [];
    const mgr = createLazyRadarLayerManager((degraded) => states.push(degraded));
    const frames: NexradFrame[] = [
      {
        id: "f0",
        label: "Now",
        minutesAgo: 0,
        tileUrlTemplate: "https://example.test/{z}/{x}/{y}",
      },
    ];

    mgr.sync(map as unknown as L.Map, frames, 0, true, false);
    const firstLayer = createdLayers[0]!;
    // Earlier tiles load fine...
    firstLayer.emit("tileload");
    expect(states.at(-1)).toBe(false);
    // ...then a mid-session outage causes 2 consecutive tile errors -> detected!
    firstLayer.emit("tileerror");
    firstLayer.emit("tileerror");
    expect(states.at(-1)).toBe(true);

    // Capture stale callback before reset removes only custom tile listeners (preserving Leaflet's internal `remove` hook)
    const staleErrorCb = firstLayer.listeners.get("tileerror")?.[0];
    mgr.reset(map as unknown as L.Map);
    expect(firstLayer.off).toHaveBeenCalledWith("tileload");
    expect(firstLayer.off).toHaveBeenCalledWith("tileerror");
    expect(firstLayer.off).not.toHaveBeenCalledWith();
    expect(map.removeLayer).toHaveBeenCalledTimes(1);
    expect(states.at(-1)).toBe(false);

    // Even if an already-queued in-flight callback runs after reset, generation guard ignores it
    staleErrorCb?.();
    staleErrorCb?.();
    expect(states.at(-1)).toBe(false);

    // WMS layers with automatic failover stay healthy when fallback loads, and degrade only after exhaustion
    const wmsCalls: { url: string; opts: Record<string, unknown> }[] = [];
    const wmsLayers: FakeLayer[] = [];
    vi.spyOn(L.tileLayer, "wms").mockImplementation((url, opts) => {
      wmsCalls.push({ url, opts: (opts ?? {}) as Record<string, unknown> });
      const listeners = new Map<string, Listener[]>();
      const layer: FakeLayer = {
        listeners,
        on(evt: string, fn: Listener) {
          const list = listeners.get(evt) ?? [];
          list.push(fn);
          listeners.set(evt, list);
          return layer;
        },
        off: vi.fn(() => {
          listeners.clear();
          return layer;
        }),
        setOpacity: vi.fn(() => layer),
        addTo: vi.fn(() => layer),
        emit(evt: string) {
          for (const fn of listeners.get(evt) ?? []) fn();
        },
      };
      wmsLayers.push(layer);
      return layer as unknown as L.TileLayer.WMS;
    });

    const wmsFrames: NexradFrame[] = [
      {
        id: "m10m",
        label: "-10m",
        minutesAgo: 10,
        tileUrlTemplate: "https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows",
        wmsLayers: "conus_bref_qcd",
        wmsTimeMode: "point",
        fallbackSources: [
          {
            url: "https://mapservices.weather.noaa.gov/eventdriven/services/radar/radar_base_reflectivity_time/ImageServer/WMSServer",
            kind: "wms",
            layers: "radar_base_reflectivity_time",
            timeMode: "window",
          },
        ],
      },
      {
        id: "live",
        label: "Live",
        minutesAgo: 0,
        tileUrlTemplate: "https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows",
        wmsLayers: "conus_bref_qcd",
        wmsTimeMode: "point",
        fallbackSources: [
          {
            url: "https://mapservices.weather.noaa.gov/eventdriven/services/radar/radar_base_reflectivity_time/ImageServer/WMSServer",
            kind: "wms",
            layers: "radar_base_reflectivity_time",
            timeMode: "window",
          },
        ],
      },
    ];
    states.length = 0;
    mgr.sync(map as unknown as L.Map, wmsFrames, 1, true, false);
    expect(wmsCalls[0]?.url).toContain("opengeo.ncep.noaa.gov");
    expect(wmsCalls[0]?.opts.time).toBeUndefined();

    // Primary WMS fails -> silently switches to MapServices fallback without emitting degraded=true
    wmsLayers[0]!.emit("tileerror");
    wmsLayers[0]!.emit("tileerror");
    expect(states).not.toContain(true);
    expect(wmsCalls[1]?.url).toContain("mapservices.weather.noaa.gov");

    // Fallback succeeds -> stays healthy, and scrubbing to past frame attaches window TIME param
    wmsLayers[1]!.emit("tileload");
    expect(states.at(-1)).toBe(false);
    mgr.sync(map as unknown as L.Map, wmsFrames, 0, true, false);
    expect(String(wmsCalls[2]?.opts.time ?? "")).toContain("/");

    // If fallback also fails (all sources exhausted), degraded banner triggers
    wmsLayers[1]!.emit("tileerror");
    wmsLayers[1]!.emit("tileerror");
    expect(states.at(-1)).toBe(true);
    mgr.reset(map as unknown as L.Map);

    // Capture-phase touchstart binding & matching capture-phase removal
    const div = document.createElement("div");
    const addSpy = vi.spyOn(div, "addEventListener");
    const removeSpy = vi.spyOn(div, "removeEventListener");
    const unbind = bindCooperativeTouchPan(
      div,
      map as unknown as L.Map,
      () => true,
      () => false
    );
    expect(addSpy).toHaveBeenCalledWith("touchstart", expect.any(Function), {
      capture: true,
      passive: true,
    });
    unbind();
    expect(removeSpy).toHaveBeenCalledWith("touchstart", expect.any(Function), {
      capture: true,
    });
  });

  it("sends sanitized error and Web Vital beacons via sendBeacon from window, PanelErrorBoundary, and PerformanceObserver", async () => {
    const sentPayloads: Record<string, unknown>[] = [];
    const sendBeaconSpy = vi.fn((_url: string, data?: BodyInit | null) => {
      if (data instanceof Blob) {
        void data
          .text()
          .then((txt) => sentPayloads.push(JSON.parse(txt) as Record<string, unknown>));
      }
      return true;
    });
    Object.defineProperty(navigator, "sendBeacon", {
      value: sendBeaconSpy,
      configurable: true,
      writable: true,
    });

    const observerCallbacks = new Map<string, (entries: PerformanceEntry[]) => void>();
    class FakePerformanceObserver {
      static readonly supportedEntryTypes = ["largest-contentful-paint", "layout-shift", "event"];
      private readonly cb: (list: { getEntries: () => PerformanceEntry[] }) => void;
      constructor(cb: (list: { getEntries: () => PerformanceEntry[] }) => void) {
        this.cb = cb;
      }
      observe(opts: { type?: string }): void {
        if (opts.type) {
          observerCallbacks.set(opts.type, (entries) => this.cb({ getEntries: () => entries }));
        }
      }
      disconnect(): void {}
    }
    vi.stubGlobal("PerformanceObserver", FakePerformanceObserver);
    window.history.replaceState(null, "", "/?lat=44.9778&lon=-93.265");

    const stop = initClientTelemetry();

    // Window error strips query params and deduplicates identical errors
    const err = new Error("Failed loading https://weather.apadgett.com/?lat=44.9&lon=-93.2");
    window.dispatchEvent(new ErrorEvent("error", { error: err, message: err.message }));
    window.dispatchEvent(new ErrorEvent("error", { error: err, message: err.message }));

    // PanelErrorBoundary emits boundary beacon
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const shouldFail = true;
    function ExplodingPanel() {
      if (shouldFail) throw new Error("Panel render boom");
      return <div />;
    }
    mount(() => (
      <PanelErrorBoundary title="Radar">
        <ExplodingPanel />
      </PanelErrorBoundary>
    ));

    // Web Vitals collected and flushed once on pagehide
    observerCallbacks.get("largest-contentful-paint")?.([{ startTime: 1850 } as PerformanceEntry]);
    observerCallbacks.get("layout-shift")?.([
      { startTime: 200, value: 0.04, hadRecentInput: false } as unknown as PerformanceEntry,
      { startTime: 400, value: 0.5, hadRecentInput: true } as unknown as PerformanceEntry,
    ]);
    observerCallbacks.get("event")?.([
      { duration: 96, interactionId: 7 } as unknown as PerformanceEntry,
    ]);

    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("pagehide"));
    stop();

    await flush();
    await new Promise((r) => setTimeout(r, 10));

    expect(sendBeaconSpy).toHaveBeenCalledWith("/api/telemetry", expect.any(Blob));
    const windowErr = sentPayloads.find((p) => p.type === "error" && p.source === "window");
    expect(windowErr).toMatchObject({
      type: "error",
      source: "window",
      path: "/",
    });
    expect(String(windowErr?.message)).not.toContain("lat=44.9");

    const boundaryErr = sentPayloads.find((p) => p.type === "error" && p.source === "boundary");
    expect(boundaryErr).toMatchObject({
      type: "error",
      source: "boundary",
      panel: "Radar",
      message: "Panel render boom",
    });

    const vitals = sentPayloads.filter((p) => p.type === "vital");
    expect(vitals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "LCP", value: 1850, rating: "good", path: "/" }),
        expect.objectContaining({ name: "CLS", value: 0.04, rating: "good", path: "/" }),
        expect.objectContaining({ name: "INP", value: 96, rating: "good", path: "/" }),
      ])
    );
    expect(vitals).toHaveLength(3);
  });
});
