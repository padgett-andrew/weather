// @vitest-environment jsdom
import { ThemeProvider } from "@apadgett/design/solid";
import { render } from "@solidjs/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AfdViewer } from "@/components/AfdViewer";
import { AlertBanner } from "@/components/AlertBanner";
import { WeatherSvgChart } from "@/components/charts/SvgCharts";
import { LocationSheet } from "@/components/LocationSheet";
import { TenDayForecast } from "@/components/TenDayForecast";
import { TodayHeroCard } from "@/components/TodayHeroCard";
import { MINNEAPOLIS_LOCATION } from "@/lib/config/locations";
import type { ForecastApiResponse, ObservationsApiResponse } from "@/lib/types/dashboard";
import type { ActiveAlert, ParsedAfd } from "@/lib/types/weather";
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

function mount(view: () => ReturnType<typeof AlertBanner>): HTMLElement {
  const el = document.createElement("div");
  document.body.appendChild(el);
  containers.push(el);
  const dispose = render(view, el);
  disposers.push(dispose);
  return el;
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("real-DOM SolidJS component smoke tests (jsdom)", () => {
  beforeEach(() => {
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
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders AlertBanner sorted by severity, keeps Winter Storm Warning collapsed by default, auto-expands Extreme warnings with role=alert, and wires Retry", async () => {
    const onRetry = vi.fn();
    const onViewRadar = vi.fn();
    const alerts: ActiveAlert[] = [
      {
        id: "minor-1",
        event: "Wind Advisory",
        severity: "Minor",
        headline: "Breezy afternoon",
        description: "Gusts to 40 mph.",
        instruction: "Secure loose objects.",
        onset: null,
        expires: null,
        senderName: "NWS MPX",
        geometry: null,
      },
      {
        id: "severe-winter-1",
        event: "Winter Storm Warning",
        severity: "Severe",
        headline: "Winter Storm Warning issued until Thursday morning",
        description: "Heavy snow accumulations of 5 to 8 inches expected.",
        instruction: "Keep an extra flashlight and food in your vehicle.",
        onset: null,
        expires: "2026-12-22T21:00:00Z",
        senderName: "NWS MPX",
        geometry: null,
      },
      {
        id: "extreme-1",
        event: "Tornado Warning",
        severity: "Extreme",
        headline: "Tornado Warning for Hennepin County",
        description: "Radar indicated rotation.",
        instruction: "Move to a basement or interior room immediately.",
        onset: null,
        expires: null,
        senderName: "NWS MPX",
        geometry: { type: "Polygon", coordinates: [] },
      },
    ];

    const root = mount(() => (
      <AlertBanner
        alerts={alerts}
        degradedAreas={["Observations"]}
        minorNotes={[]}
        onRetry={onRetry}
        onViewRadar={onViewRadar}
      />
    ));
    await flush();

    const urgentAlerts = Array.from(root.querySelectorAll('[role="alert"]'));
    expect(urgentAlerts).toHaveLength(2);
    expect(urgentAlerts[0]?.getAttribute("aria-live")).toBe("assertive");
    expect(urgentAlerts[0]?.textContent).toContain("Tornado Warning");
    expect(urgentAlerts[0]?.textContent).toContain(
      "Move to a basement or interior room immediately."
    );

    const toggleButtons = Array.from(root.querySelectorAll("button[aria-expanded]"));
    expect(toggleButtons[0]?.textContent).toContain("Tornado Warning");
    expect(toggleButtons[0]?.getAttribute("aria-expanded")).toBe("true");
    expect(toggleButtons[1]?.textContent).toContain("Winter Storm Warning");
    expect(toggleButtons[1]?.getAttribute("aria-expanded")).toBe("false");
    expect(urgentAlerts[1]?.textContent).not.toContain("Heavy snow accumulations of 5 to 8 inches");
    expect(toggleButtons[2]?.textContent).toContain("Wind Advisory");
    expect(toggleButtons[2]?.getAttribute("aria-expanded")).toBe("false");

    // Clicking the collapsed Winter Storm Warning expands its full description and instructions
    (toggleButtons[1] as HTMLButtonElement | undefined)?.click();
    await flush();
    expect(toggleButtons[1]?.getAttribute("aria-expanded")).toBe("true");
    expect(urgentAlerts[1]?.textContent).toContain("Heavy snow accumulations of 5 to 8 inches");
    expect(urgentAlerts[1]?.textContent).toContain("Keep an extra flashlight");

    const radarBtn = Array.from(root.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("View on Radar")
    );
    expect(radarBtn).toBeDefined();
    radarBtn?.click();
    expect(onViewRadar).toHaveBeenCalledTimes(1);

    const retryBtn = Array.from(root.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Retry")
    );
    expect(retryBtn).toBeDefined();
    retryBtn?.click();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders TodayHeroCard with 24h precip ring label and fires explainer callback on click", async () => {
    const onExplainPop = vi.fn();
    const obs: ObservationsApiResponse = {
      location: "Minneapolis, MN",
      observations: [
        {
          stationId: "KMSP",
          stationName: "MSP",
          role: "primary",
          observedAt: "2026-12-19T18:00:00Z",
          tempF: 28,
          dewpointF: 18,
          windMph: 11,
          windGustMph: 20,
          windDirDeg: 315,
          pressureHpa: 1016,
          visibilityMi: 10,
          textDescription: "Light Snow",
          status: "ok",
        },
      ],
      spread: {
        primaryStationId: "KMSP",
        tempMinF: 28,
        tempMaxF: 28,
        tempSpreadF: 0,
        maxGustMph: 20,
        reportingStations: 1,
        totalStations: 1,
      },
      alerts: [],
      degradedSources: [],
      fetchedAt: "2026-12-19T18:00:00Z",
    };
    const nuance = buildWeatherNuanceSnapshot({
      observations: obs,
      forecast: null,
      ensemble: null,
      models: null,
      climate: null,
      now: new Date("2026-12-19T18:00:00Z"),
    });

    const root = mount(() => (
      <TodayHeroCard
        location={MINNEAPOLIS_LOCATION}
        observations={obs}
        forecast={null}
        nuance={nuance}
        now={new Date("2026-12-19T18:00:00Z")}
        loading={false}
        onExplainPop={onExplainPop}
        onExplainDewPoint={vi.fn()}
        onExplainModels={vi.fn()}
      />
    ));
    await flush();

    expect(root.textContent).toContain("28°");
    expect(root.textContent).toContain("24h precip");
    expect(root.textContent).toContain("Outlook unavailable");
    const ringBtn = root.querySelector('button[aria-label*="precipitation"]');
    expect(ringBtn).not.toBeNull();
    (ringBtn as HTMLButtonElement).click();
    expect(onExplainPop).toHaveBeenCalledTimes(1);

    const loadingOutlookRoot = mount(() => (
      <TodayHeroCard
        location={MINNEAPOLIS_LOCATION}
        observations={obs}
        forecast={null}
        nuance={nuance}
        now={new Date("2026-12-19T18:00:00Z")}
        loading={false}
        outlookLoading={true}
        onExplainPop={onExplainPop}
        onExplainDewPoint={vi.fn()}
        onExplainModels={vi.fn()}
      />
    ));
    await flush();
    expect(loadingOutlookRoot.textContent).not.toContain("Outlook unavailable");
  });

  it("supports keyboard scrubbing with aria-live readout and vertical Now marker in WeatherSvgChart", async () => {
    const root = mount(() => (
      <WeatherSvgChart
        ariaLabel="Hourly temp forecast chart"
        labels={["12p", "1p", "2p", "3p"]}
        readoutNotes={["Clear", "Cloudy", "Light Rain", "Clear"]}
        yUnit="°"
        verticalMarkers={[{ index: 1, color: "#6aa0cc", label: "Now" }]}
        series={[{ id: "temp", label: "Temp", color: "#dfb267", values: [42.4, 45.2, 46.8, 44.1] }]}
      />
    ));
    await flush();

    const svg = root.querySelector('svg[role="img"]');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("tabindex")).toBe("0");
    expect(svg?.getAttribute("aria-roledescription")).toBe("interactive chart");
    expect(svg?.textContent).toContain("Now");

    const live = root.querySelector('[aria-live="polite"]');
    svg?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await flush();
    expect(live?.textContent).toContain("12p");
    expect(live?.textContent).toContain("Clear");
    expect(live?.textContent).toContain("Temp 42°");

    svg?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await flush();
    expect(live?.textContent).toContain("1p");
    expect(live?.textContent).toContain("Cloudy");
    expect(live?.textContent).toContain("Temp 45°");

    svg?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flush();
    expect(live?.textContent).toBe("");
  });

  it("supports ArrowDown keyboard listbox navigation in TenDayForecast", async () => {
    const forecast: ForecastApiResponse = {
      lat: 44.9778,
      lon: -93.265,
      timezone: "America/Chicago",
      sourceModel: "NBM",
      daily: [
        {
          date: "2026-12-19",
          weatherCode: 0,
          tempMaxF: 32,
          tempMinF: 18,
          feelsLikeMaxF: 26,
          feelsLikeMinF: 10,
          precipProbMaxPct: 10,
          precipSumIn: 0,
          snowfallSumIn: 0,
          windMaxMph: 10,
          windGustMaxMph: 18,
          windDirDominantDeg: 300,
          uvIndexMax: 2,
          cloudCoverMeanPct: 20,
          sunrise: "2026-12-19T07:48",
          sunset: "2026-12-19T16:33",
        },
        {
          date: "2026-12-20",
          weatherCode: 71,
          tempMaxF: 29,
          tempMinF: 14,
          feelsLikeMaxF: 22,
          feelsLikeMinF: 5,
          precipProbMaxPct: 60,
          precipSumIn: 0.2,
          snowfallSumIn: 2.1,
          windMaxMph: 14,
          windGustMaxMph: 24,
          windDirDominantDeg: 320,
          uvIndexMax: 1,
          cloudCoverMeanPct: 85,
          sunrise: "2026-12-20T07:49",
          sunset: "2026-12-20T16:33",
        },
      ],
      hourly: [
        {
          validTime: "2026-12-19T12:00",
          date: "2026-12-19",
          tempF: 30,
          feelsLikeF: 24,
          dewpointF: 18,
          humidityPct: 60,
          precipProbPct: 10,
          precipIn: 0,
          snowfallIn: 0,
          weatherCode: 0,
          cloudCoverPct: 20,
          windMph: 10,
          windGustMph: 18,
          windDirDeg: 300,
          isDay: true,
        },
      ],
      degradedSources: [],
      fetchedAt: "2026-12-19T18:00:00Z",
    };

    const root = mount(() => (
      <ThemeProvider storageKey="test:theme" defaultPreference="dark" fallbackTheme="dark">
        <TenDayForecast
          locationId="minneapolis-mn"
          forecast={forecast}
          currentTempF={28}
          now={new Date("2026-12-19T18:00:00Z")}
          loading={false}
        />
      </ThemeProvider>
    ));
    await flush();

    const options = Array.from(root.querySelectorAll('[role="option"]')) as HTMLButtonElement[];
    expect(options).toHaveLength(2);
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
    expect(options[0]?.getAttribute("tabindex")).toBe("0");
    expect(options[1]?.getAttribute("tabindex")).toBe("-1");

    options[0]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await flush();
    expect(options[1]?.getAttribute("aria-selected")).toBe("true");
    expect(options[1]?.getAttribute("tabindex")).toBe("0");
  });

  it("shows single saved city with direct unstar and debounced autocomplete in LocationSheet", async () => {
    vi.useFakeTimers();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith("/api/location/search")) {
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
    const onToggleFavorite = vi.fn();

    const root = mount(() => (
      <LocationSheet
        open={true}
        onClose={vi.fn()}
        activeLocation={MINNEAPOLIS_LOCATION}
        favorites={[MINNEAPOLIS_LOCATION]}
        onSelectLocation={vi.fn()}
        onToggleFavorite={onToggleFavorite}
      />
    ));
    await flush();

    // Sheet renders via Portal into document.body, so query document.body
    expect(document.body.textContent).toContain("Saved locations");
    expect(document.body.textContent).toContain("Active US weather");
    const unstarBtn = document.body.querySelector(
      'button[aria-label*="Remove Minneapolis, MN from saved locations"]'
    ) as HTMLButtonElement | null;
    expect(unstarBtn).not.toBeNull();
    unstarBtn?.click();
    expect(onToggleFavorite).toHaveBeenCalledWith(MINNEAPOLIS_LOCATION);

    const input = document.body.querySelector(
      'input[aria-label="Search cities"]'
    ) as HTMLInputElement | null;
    expect(input).not.toBeNull();
    input!.value = "Portland, ME";
    input!.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.advanceTimersByTimeAsync(300);
    await flush();

    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/location/search?q=Portland%2C%20ME",
      expect.any(Object)
    );
    expect(document.body.textContent).toContain("Portland, Maine");
    expect(root).toBeTruthy();
  });

  it("renders fade mask on truncated AFD text and toggles Read more / Show less", async () => {
    const longBody = Array.from({ length: 22 }, (_, i) => `Line ${i + 1}: Forecast details.`).join(
      "\n"
    );
    const afd: ParsedAfd = {
      productId: "afd-1",
      issuingOffice: "MPX",
      issuedAt: "2026-12-19T18:00:00Z",
      keyMessages: longBody,
      shortTerm: null,
      longTerm: null,
      discussion: null,
      aviation: null,
      forecaster: "TEST",
      sections: [{ key: "KEY", title: "Key Messages", body: longBody }],
      rawText: longBody,
    };

    const root = mount(() => (
      <AfdViewer nwsOffice="MPX" afd={afd} timeZone="America/Chicago" loading={false} />
    ));
    await flush();

    const toggle = Array.from(root.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Read more")
    );
    expect(toggle).toBeDefined();
    expect(root.querySelector(".bg-gradient-to-t")).not.toBeNull();

    toggle?.click();
    await flush();
    expect(toggle?.textContent).toContain("Show less");
    expect(root.querySelector(".bg-gradient-to-t")).toBeNull();
  });
});
