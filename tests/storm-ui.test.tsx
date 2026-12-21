// @vitest-environment jsdom
import { ThemeProvider } from "@apadgett/design/solid";
import { render } from "@solidjs/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EnsembleChart } from "@/components/EnsembleChart";
import { ForecastGraphs } from "@/components/ForecastGraphs";
import { ModelComparison } from "@/components/ModelComparison";
import { RadarMap } from "@/components/RadarMap";
import { StormOutlookCard } from "@/components/StormOutlookCard";
import { TenDayForecast } from "@/components/TenDayForecast";
import { TodayHeroCard } from "@/components/TodayHeroCard";
import { WinterRealityPanel } from "@/components/WinterRealityPanel";
import { MINNEAPOLIS_LOCATION } from "@/lib/config/locations";
import type {
  ConvectiveApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  WinterMapApiResponse,
} from "@/lib/types/dashboard";
import type {
  DailyForecastPoint,
  HourlyForecastPoint,
  NwsGridpointSnowSummary,
  UpcomingStormBriefing,
  WinterRealitySummary,
} from "@/lib/types/weather";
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
  const dispose = render(view as () => ReturnType<typeof StormOutlookCard>, el);
  disposers.push(dispose);
  return el;
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("snow volume, storm outlook briefing & spatial winter map UI (jsdom)", () => {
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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders StormOutlookCard on active storm briefings and stays completely empty on quiet days", async () => {
    const quietRoot = mount(() => (
      <StormOutlookCard briefing={null} onOpenSnowBands={vi.fn()} onOpenModels={vi.fn()} />
    ));
    await flush();
    expect(quietRoot.textContent).toBe("");

    const onOpenSnowBands = vi.fn();
    const onOpenModels = vi.fn();
    const briefing: UpcomingStormBriefing = {
      headline: "Midweek winter storm brings heavy snow risk",
      timingSummary: "Late Tuesday night through Wednesday night; heaviest Wednesday afternoon.",
      snowRangeText: '0.3"–10" possible',
      nwsOfficialText: 'NWS forecast: 7" snow',
      exceedanceText: 'Snow odds: 1"+ 75% · 4"+ 43% · 8"+ 16%',
      uncertaintyText: "Models disagree on where the narrow heavy snow band tracks.",
      impactsText: "Gusts up to 35 mph could cause blowing snow and slick travel.",
      snowP10In: 0.3,
      snowP50In: 3.1,
      snowP90In: 10.0,
      nwsOfficialSnowIn: 7.0,
      modelMinSnowIn: 1.2,
      modelMaxSnowIn: 10.7,
      peakDayLabel: "Wednesday",
      tone: "watch",
      hasSpatialBands: true,
    };

    const root = mount(() => (
      <StormOutlookCard
        briefing={briefing}
        onOpenSnowBands={onOpenSnowBands}
        onOpenModels={onOpenModels}
      />
    ));
    await flush();

    expect(root.textContent).toContain("Midweek winter storm brings heavy snow risk");
    expect(root.textContent).toContain("Low-end");
    expect(root.textContent).toContain('0.3"');
    expect(root.textContent).toContain("Expected");
    expect(root.textContent).toContain("NWS");
    expect(root.textContent).toContain('7"');
    expect(root.textContent).toContain("High-end");
    expect(root.textContent).toContain('10"');
    expect(root.textContent).toContain('Snow odds: 1"+ 75% · 4"+ 43% · 8"+ 16%');
    expect(root.textContent).toContain("Why totals may shift:");
    expect(root.textContent).toContain("What to plan for:");

    const buttons = Array.from(root.querySelectorAll("button"));
    buttons.find((b) => b.textContent?.includes("View snow bands"))?.click();
    buttons.find((b) => b.textContent?.includes("Compare models"))?.click();
    expect(onOpenSnowBands).toHaveBeenCalledTimes(1);
    expect(onOpenModels).toHaveBeenCalledTimes(1);
  });

  it("plots snowfall rate bars by default in ForecastGraphs Precip tab with Snow | Liquid toggle and liquid readout", async () => {
    const day: DailyForecastPoint = {
      date: "2026-12-23",
      weatherCode: 75,
      tempMaxF: 28,
      tempMinF: 12,
      feelsLikeMaxF: 16,
      feelsLikeMinF: -2,
      precipProbMaxPct: 80,
      precipSumIn: 0.48,
      snowfallSumIn: 4.7,
      windMaxMph: 20,
      windGustMaxMph: 35,
      windDirDominantDeg: 315,
      uvIndexMax: 1,
      cloudCoverMeanPct: 100,
      sunrise: "2026-12-23T07:50",
      sunset: "2026-12-23T16:35",
    };
    const hourly: HourlyForecastPoint[] = [
      {
        validTime: "2026-12-23T12:00",
        date: "2026-12-23",
        tempF: 25,
        feelsLikeF: 12,
        dewpointF: 22,
        humidityPct: 88,
        precipProbPct: 80,
        precipIn: 0.06,
        snowfallIn: 0.8,
        weatherCode: 75,
        cloudCoverPct: 100,
        windMph: 18,
        windGustMph: 32,
        windDirDeg: 320,
        isDay: true,
      },
      {
        validTime: "2026-12-23T13:00",
        date: "2026-12-23",
        tempF: 24,
        feelsLikeF: 10,
        dewpointF: 21,
        humidityPct: 88,
        precipProbPct: 85,
        precipIn: 0.08,
        snowfallIn: 1.1,
        weatherCode: 75,
        cloudCoverPct: 100,
        windMph: 20,
        windGustMph: 35,
        windDirDeg: 320,
        isDay: true,
      },
    ];

    const root = mount(() => (
      <ThemeProvider storageKey="test:theme" defaultPreference="dark" fallbackTheme="dark">
        <ForecastGraphs
          selectedDay={day}
          selectedDayIndex={2}
          todayIsoDate="2026-12-21"
          hourly={hourly}
          timezone="America/Chicago"
          now={new Date("2026-12-21T18:00:00Z")}
        />
      </ThemeProvider>
    ));
    await flush();

    const tabs = Array.from(root.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    expect(tabs).toHaveLength(4);
    tabs[1]?.click();
    await flush();

    expect(root.textContent).toContain("Snow (in/hr)");
    expect(root.textContent).toContain("Liquid");

    const svg = root.querySelector('svg[role="img"]')!;
    const live = root.querySelector('[role="status"][aria-live="polite"]')!;
    svg.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await flush();
    expect(live.textContent).toContain('0.8"/hr · 0.06" liquid');
    expect(live.textContent).toContain("80%");

    const liquidBtn = Array.from(root.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Liquid"
    );
    liquidBtn?.click();
    await flush();
    expect(root.textContent).toContain("Liquid (in/hr)");
  });

  it("shows explicit snow labels, NWS divergence ranges, and low-prob snow in TenDayForecast & ForecastDaySummary", async () => {
    const nwsSnow: NwsGridpointSnowSummary = {
      office: "MPX",
      gridX: 107,
      gridY: 71,
      updatedAt: "2026-12-21T00:00:00Z",
      totalSnow96hIn: 7.0,
      totalIce96hIn: 0,
      totalQpf96hIn: 0.48,
      impliedSlr: 14.6,
      peakWindowStartIso: "2026-12-23T12:00:00Z",
      peakWindowEndIso: "2026-12-23T18:00:00Z",
      peakWindowSnowIn: 2.6,
      daily: [{ date: "2026-12-23", snowIn: 4.7, iceIn: 0, qpfIn: 0.48 }],
      bins: [],
    };
    const forecast: ForecastApiResponse = {
      lat: 44.9778,
      lon: -93.265,
      timezone: "America/Chicago",
      sourceModel: "Open-Meteo",
      nwsSnow,
      daily: [
        {
          date: "2026-12-22",
          weatherCode: 71,
          tempMaxF: 30,
          tempMinF: 20,
          feelsLikeMaxF: 22,
          feelsLikeMinF: 10,
          precipProbMaxPct: 10,
          precipSumIn: 0.05,
          snowfallSumIn: 0.6,
          windMaxMph: 12,
          windGustMaxMph: 20,
          windDirDominantDeg: 290,
          uvIndexMax: 1,
          cloudCoverMeanPct: 80,
          sunrise: "2026-12-22T07:50",
          sunset: "2026-12-22T16:34",
        },
        {
          date: "2026-12-23",
          weatherCode: 75,
          tempMaxF: 28,
          tempMinF: 12,
          feelsLikeMaxF: 15,
          feelsLikeMinF: -3,
          precipProbMaxPct: 68,
          precipSumIn: 0.19,
          snowfallSumIn: 1.2,
          windMaxMph: 20,
          windGustMaxMph: 35,
          windDirDominantDeg: 320,
          uvIndexMax: 1,
          cloudCoverMeanPct: 100,
          sunrise: "2026-12-23T07:50",
          sunset: "2026-12-23T16:35",
        },
      ],
      hourly: [],
      degradedSources: [],
      fetchedAt: "2026-12-21T00:00:00Z",
    };

    const root = mount(() => (
      <ThemeProvider storageKey="test:theme" defaultPreference="dark" fallbackTheme="dark">
        <TenDayForecast
          locationId="minneapolis-mn"
          forecast={forecast}
          nwsSnow={nwsSnow}
          currentTempF={26}
          now={new Date("2026-12-22T18:00:00Z")}
          loading={false}
        />
      </ThemeProvider>
    ));
    await flush();

    expect(root.textContent).toContain('0.6" snow');
    expect(root.textContent).toContain('68% · 1.2–4.7" snow');

    const options = Array.from(root.querySelectorAll('[role="option"]')) as HTMLButtonElement[];
    options[1]?.click();
    await flush();
    expect(root.textContent).toContain('4.7"');
    expect(root.textContent).not.toContain('4.7" snow0.48"');
    expect(root.textContent).toContain('0.48" liquid');
  });

  it("auto-defaults EnsembleChart to 96h Snow mode with exceedance odds and passes mode to onExplain", async () => {
    const onExplain = vi.fn();
    const band = (p10: number, p50: number, p90: number) => ({
      p10,
      p50,
      p90,
      min: 0,
      max: p90 + 2,
      validMembers: 122,
    });
    const ensemble: EnsembleApiResponse = {
      lat: 44.9778,
      lon: -93.265,
      timezone: "America/Chicago",
      totalMembers: 122,
      modelCounts: { gfs: 31, ecmwf: 51, icon: 40 },
      windows: {
        h24: {
          hours: 24,
          totalMembers: 122,
          validMembers: 122,
          wetMembers: 0,
          agreementPct: 0,
          qpfIn: band(0, 0, 0),
          conditionalQpfIn: band(0, 0, 0),
          snowIn: band(0, 0, 0),
          conditionalSnowIn: band(0, 0, 0),
        },
        h48: {
          hours: 48,
          totalMembers: 122,
          validMembers: 122,
          wetMembers: 20,
          agreementPct: 16,
          qpfIn: band(0, 0.05, 0.2),
          conditionalQpfIn: band(0.02, 0.1, 0.25),
          snowIn: band(0, 0.2, 1.0),
          conditionalSnowIn: band(0.2, 0.5, 1.4),
        },
        h72: {
          hours: 72,
          totalMembers: 122,
          validMembers: 122,
          wetMembers: 90,
          agreementPct: 74,
          qpfIn: band(0.04, 0.45, 1.0),
          conditionalQpfIn: band(0.1, 0.55, 1.1),
          snowIn: band(0.1, 2.0, 5.6),
          conditionalSnowIn: band(0.5, 2.5, 6.2),
        },
        h96: {
          hours: 96,
          totalMembers: 122,
          validMembers: 122,
          wetMembers: 100,
          agreementPct: 82,
          qpfIn: band(0.05, 0.64, 1.42),
          conditionalQpfIn: band(0.15, 0.72, 1.5),
          snowIn: band(0.3, 3.1, 10.0),
          conditionalSnowIn: band(0.8, 3.8, 10.4),
          snowExceedance: {
            ge1Pct: 75,
            ge2Pct: 62,
            ge4Pct: 43,
            ge6Pct: 26,
            ge8Pct: 16,
            ge12Pct: 0,
          },
        },
      },
      hourly: [
        {
          validTime: "2026-12-21T00:00",
          precipIn: band(0, 0, 0),
          cumulativePrecipIn: band(0, 0, 0),
          cumulativeSnowIn: band(0, 0, 0),
          agreementPct: 0,
        },
        {
          validTime: "2026-12-24T12:00",
          precipIn: band(0, 0.1, 0.3),
          cumulativePrecipIn: band(0.05, 0.64, 1.42),
          cumulativeSnowIn: band(0.3, 3.1, 10.0),
          agreementPct: 82,
        },
      ],
      degradedSources: [],
      fetchedAt: "2026-12-21T00:00:00Z",
    };

    const root = mount(() => (
      <ThemeProvider storageKey="test:theme" defaultPreference="dark" fallbackTheme="dark">
        <EnsembleChart ensemble={ensemble} loading={false} onExplain={onExplain} />
      </ThemeProvider>
    ));
    await flush();

    expect(root.textContent).toContain("96h Snowfall Spread");
    expect(root.textContent).toContain('3.1"');
    expect(root.textContent).toContain("Chance of totals:");
    expect(root.textContent).toContain('1"+ 75%');
    expect(root.textContent).toContain('4"+ 43%');
    expect(root.textContent).toContain('8"+ 16%');
    expect(root.textContent).not.toContain('12"+');

    const infoBtn = root.querySelector('button[aria-label="How to read snowfall spread"]');
    (infoBtn as HTMLButtonElement | null)?.click();
    expect(onExplain).toHaveBeenCalledWith(expect.objectContaining({ mode: "snow", hours: 96 }));
  });

  it("renders 96h snowfall totals, HRRR dash null handling, and Snow chart tab in ModelComparison", async () => {
    const modelsData: ModelsApiResponse = {
      lat: 44.9778,
      lon: -93.265,
      timezone: "America/Chicago",
      times: ["2026-12-22T00:00", "2026-12-23T12:00"],
      models: [
        {
          modelId: "ncep_nbm_conus",
          label: "NBM",
          status: "ok",
          qpf24hIn: 0,
          qpf48hIn: 0.1,
          qpf72hIn: 0.35,
          qpf96hIn: 0.43,
          snow24hIn: 0,
          snow48hIn: 1.0,
          snow72hIn: 3.5,
          snow96hIn: 5.0,
          minTemp24hF: 18,
          maxTemp24hF: 30,
          maxGust24hMph: 22,
          peakCape24hJKg: 0,
          hourlyPrecipIn: [0, 0.43],
          hourlySnowIn: [0, 5.0],
          hourlyTempF: [25, 22],
        },
        {
          modelId: "ncep_hrrr_conus",
          label: "HRRR",
          status: "ok",
          qpf24hIn: 0,
          qpf48hIn: 0,
          qpf72hIn: null,
          qpf96hIn: null,
          snow24hIn: 0,
          snow48hIn: 0,
          snow72hIn: null,
          snow96hIn: null,
          minTemp24hF: 19,
          maxTemp24hF: 31,
          maxGust24hMph: 18,
          peakCape24hJKg: 0,
          hourlyPrecipIn: [0, null],
          hourlySnowIn: [0, null],
          hourlyTempF: [26, null],
        },
      ],
      primarySeries: null,
      winter: null,
      degradedSources: [],
      fetchedAt: "2026-12-21T00:00:00Z",
    };

    const root = mount(() => (
      <ThemeProvider storageKey="test:theme" defaultPreference="dark" fallbackTheme="dark">
        <ModelComparison modelsData={modelsData} loading={false} />
      </ThemeProvider>
    ));
    await flush();

    expect(root.textContent).toContain("96h Precip");
    expect(root.textContent).toContain("96h Snow");
    expect(root.textContent).toContain('5.0"');
    expect(root.textContent).toContain("Snow");

    const hrrrRow = Array.from(root.querySelectorAll("tbody tr")).find((tr) =>
      tr.textContent?.includes("HRRR")
    );
    const cells = Array.from(hrrrRow?.querySelectorAll("td") ?? []).map((td) =>
      td.textContent?.trim()
    );
    // 24h Precip = Dry, 48h Precip = Dry, 96h Precip = —, 48h Snow = 0.0", 96h Snow = —
    expect(cells[3]).toBe("—");
    expect(cells[5]).toBe("—");
  });

  it("switches RadarMap across Live Radar, Snow Bands, and Storm Shape modes with WPC point odds legend", async () => {
    const convective: ConvectiveApiResponse = {
      lat: 44.9778,
      lon: -93.265,
      spcDay1Category: "NONE",
      spcOutlooks: [],
      spcDay1GeoJson: null,
      localStormReports: [],
      nexradFrames: [
        {
          id: "n0q-0",
          label: "Now",
          minutesAgo: 0,
          tileUrlTemplate: "https://mesonet.agron.iastate.edu/cache/tile.py/{z}/{x}/{y}.png",
        },
      ],
      degradedSources: [],
      fetchedAt: "2026-12-21T00:00:00Z",
    };
    const winterMap: WinterMapApiResponse = {
      fetchedAt: "2026-12-21T00:00:00Z",
      activePwpfDay: 3,
      activeChartDay: 3,
      pwpfBands: [
        {
          threshold: "snow4",
          day: 3,
          riskLevel: 2,
          label: "Moderate",
          probRangeText: "40–69%",
          validStart: "2026-12-23T00:00:00Z",
          validEnd: "2026-12-24T00:00:00Z",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [-95, 43],
                [-91, 43],
                [-91, 46],
                [-95, 46],
                [-95, 43],
              ],
            ],
          },
        },
      ],
      wsoBands: [],
      chartPrecip: [
        {
          kind: "mix",
          day: 3,
          label: "Rain / Snow Mix",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [-95, 43],
                [-91, 43],
                [-91, 46],
                [-95, 46],
                [-95, 43],
              ],
            ],
          },
        },
      ],
      chartFronts: [],
      chartCenters: [],
      regionalGrid: [],
      pointOdds: {
        snow4PctRange: "40–69%",
        snow8PctRange: "10–39%",
        snow12PctRange: null,
        ice025PctRange: null,
        wsoPct: 30,
        activeDay: 3,
        precipTypeAtPoint: "mix",
      },
      degradedSources: [],
    };

    const root = mount(() => (
      <ThemeProvider storageKey="test:theme" defaultPreference="dark" fallbackTheme="dark">
        <RadarMap
          location={MINNEAPOLIS_LOCATION}
          convective={convective}
          winterMap={winterMap}
          preferredMode="bands"
          alerts={[]}
          visible={true}
        />
      </ThemeProvider>
    ));
    await flush();

    expect(root.textContent).toContain("Live Radar");
    expect(root.textContent).toContain("Snow Bands");
    expect(root.textContent).toContain("Storm Shape");
    expect(root.textContent).toContain('40–69% chance of 4"+ snow');
    expect(root.querySelector('input[aria-label="Radar frame timeline"]')).toBeNull();

    const shapeBtn = Array.from(root.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Storm Shape"
    );
    shapeBtn?.click();
    await flush();
    expect(root.textContent).toContain("Rain / snow transition zone");

    const liveBtn = Array.from(root.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Live Radar"
    );
    liveBtn?.click();
    await flush();
    expect(root.querySelector('input[aria-label="Radar frame timeline"]')).not.toBeNull();
  });

  it("handles ice-only StormOutlookCard without 0in snow triad, prevents inverted bounds, prefers NWS SLR in WinterRealityPanel, and surfaces snowSpreadIn on TodayHeroCard", async () => {
    const iceBriefing: UpcomingStormBriefing = {
      headline: "Freezing rain risk midweek",
      timingSummary: "Wednesday morning into afternoon.",
      snowRangeText: 'Up to 0.30" ice accretion possible',
      nwsOfficialText: null,
      exceedanceText: 'NOAA odds: 40–69% chance of 0.25"+ ice',
      uncertaintyText: "Surface temperatures hover right near 32°.",
      impactsText: "Glazing on bridges and power lines possible.",
      snowP10In: 0,
      snowP50In: 0,
      snowP90In: 0,
      nwsOfficialSnowIn: 0,
      modelMinSnowIn: 0,
      modelMaxSnowIn: 0,
      peakDayLabel: "Wednesday",
      tone: "warning",
      hasSpatialBands: true,
    };
    const iceRoot = mount(() => (
      <StormOutlookCard briefing={iceBriefing} onOpenSnowBands={vi.fn()} onOpenModels={vi.fn()} />
    ));
    await flush();
    expect(iceRoot.textContent).toContain('Up to 0.30" ice accretion possible');
    expect(iceRoot.textContent).toContain("View storm bands");
    expect(iceRoot.textContent).not.toContain("Low-end");
    expect(iceRoot.querySelector(".tonal-tile")).toBeNull();

    const invertedBriefing: UpcomingStormBriefing = {
      ...iceBriefing,
      headline: "Snowstorm approaching",
      snowP10In: 1.0,
      snowP50In: 3.5,
      snowP90In: 6.0,
      nwsOfficialSnowIn: 7.0,
    };
    const invRoot = mount(() => (
      <StormOutlookCard
        briefing={invertedBriefing}
        onOpenSnowBands={vi.fn()}
        onOpenModels={vi.fn()}
      />
    ));
    await flush();
    expect(invRoot.textContent).toContain("High-end");
    expect(invRoot.textContent).toContain('7"');
    expect(invRoot.textContent).not.toContain('6"');

    const winter: WinterRealitySummary = {
      estimatedSlr: 7,
      slrSource: "model-ratio",
      minTemp850C: -17.6,
      maxTemp850C: 3.3,
      minFreezingLevelFt: 0,
      rainSnowLineRisk: false,
      dominantPType: "all-snow",
      refreezeRisk: "none",
      refreezeReason: null,
      totalSnowIn: 1.2,
      totalPrecipIn: 0.19,
      windowHours: 96,
      peakSnowRateInPerHr: 0.5,
      peakSnowTime: "2026-12-23T15:00",
      hourly: [],
    };
    const nwsSnow: NwsGridpointSnowSummary = {
      office: "MPX",
      gridX: 107,
      gridY: 71,
      updatedAt: "2026-12-21T00:00:00Z",
      totalSnow96hIn: 7.0,
      totalIce96hIn: 0,
      totalQpf96hIn: 0.48,
      impliedSlr: 14.9,
      peakWindowStartIso: null,
      peakWindowEndIso: null,
      peakWindowSnowIn: null,
      daily: [],
      bins: [],
    };
    const wpRoot = mount(() => (
      <ThemeProvider storageKey="test:theme" defaultPreference="dark" fallbackTheme="dark">
        <WinterRealityPanel winter={winter} nwsSnow={nwsSnow} loading={false} />
      </ThemeProvider>
    ));
    await flush();
    expect(wpRoot.textContent).toContain("15:1");
    expect(wpRoot.textContent).toContain("Fluffy");
    expect(wpRoot.textContent).toContain('NWS 96h forecast 7"');
    expect(wpRoot.textContent).not.toContain('96h snow 1.2"');

    const baseNuance = buildWeatherNuanceSnapshot({
      observations: null,
      forecast: null,
      ensemble: null,
      models: null,
      climate: null,
      now: new Date("2026-12-21T00:00:00Z"),
    });
    const heroRoot = mount(() => (
      <TodayHeroCard
        location={MINNEAPOLIS_LOCATION}
        observations={null}
        forecast={null}
        nuance={{
          ...baseNuance,
          modelConsensus: {
            label: "Low agreement",
            tone: "amber",
            detail: "Models diverge sharply on snowfall.",
            tempSpreadF: 3,
            qpfSpreadIn: 0,
            snowSpreadIn: 6.3,
            activeCount: 4,
          },
        }}
        now={new Date("2026-12-21T00:00:00Z")}
        loading={false}
        onExplainPop={vi.fn()}
        onExplainDewPoint={vi.fn()}
        onExplainModels={vi.fn()}
      />
    ));
    await flush();
    expect(heroRoot.textContent).toContain('6.3" snow spread');
    expect(heroRoot.textContent).not.toContain("Models 3° apart");
  });
});
