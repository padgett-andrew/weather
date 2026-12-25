import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sortAlertsBySeverity } from "@/components/AlertBanner";
import { type LocationConfig, MINNEAPOLIS_LOCATION } from "@/lib/config/locations";
import { formatRelativeAge, readDashboardCache, writeDashboardCache } from "@/lib/dashboard-cache";
import {
  createDashboardLoader,
  type DashboardFetcher,
  type DashboardLoadTargets,
} from "@/lib/dashboard-loader";
import { classifyDegradation } from "@/lib/degradation";
import type * as Api from "@/lib/types/dashboard";
import type { WindowAgreementSummary } from "@/lib/types/weather";
import {
  buildWeatherUrl,
  findMatchingLocation,
  parseWeatherUrlParams,
  syncWeatherUrl,
} from "@/lib/url-state";
import { buildPercentileBand } from "@/services/domain/ensemble-stats";

const ISO = "2026-12-17T12:00:00Z";
const MODEL_COUNTS = { gfs_seamless: 30, ecmwf_ifs025: 50, icon_seamless: 20 };

const DENVER: LocationConfig = {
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

const SEATTLE: LocationConfig = {
  id: "seattle-wa",
  name: "Seattle",
  state: "WA",
  lat: 47.6062,
  lon: -122.3321,
  timezone: "America/Los_Angeles",
  nwsOffice: "SEW",
  nwsGridX: 124,
  nwsGridY: 67,
  nexradSite: "KATX",
  stations: [
    {
      id: "KSEA",
      name: "Seattle-Tacoma",
      lat: 47.45,
      lon: -122.31,
      role: "primary",
    },
  ],
};

function makeWindow(agreementPct: number, p50: number, p90: number): WindowAgreementSummary {
  return {
    hours: 24,
    totalMembers: 100,
    validMembers: 100,
    wetMembers: agreementPct,
    agreementPct,
    qpfIn: buildPercentileBand([0, 0, p50]),
    conditionalQpfIn: {
      p10: p50 * 0.5,
      p50,
      p90,
      min: p50 * 0.4,
      max: p90 * 1.1,
      validMembers: agreementPct,
    },
    snowIn: buildPercentileBand([0]),
    conditionalSnowIn: buildPercentileBand([]),
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function createMockDashboardState() {
  const state = {
    alerts: null as Api.AlertsApiResponse | null,
    observations: null as Api.ObservationsApiResponse | null,
    forecast: null as Api.ForecastApiResponse | null,
    ensemble: null as Api.EnsembleApiResponse | null,
    models: null as Api.ModelsApiResponse | null,
    afd: null as Api.AfdApiResponse | null,
    convective: null as Api.ConvectiveApiResponse | null,
    winterMap: null as Api.WinterMapApiResponse | null,
    climate: null as Api.ClimateApiResponse | null,
    clientErrors: [] as string[],
    failedAreas: [] as string[],
    loading: false,
    refreshing: false,
    lastUpdatedAt: null as number | null,
  };
  const targets: DashboardLoadTargets = {
    setAlerts: (v) => {
      state.alerts = v;
    },
    setObservations: (v) => {
      state.observations = v;
    },
    setForecast: (v) => {
      state.forecast = v;
    },
    setEnsemble: (v) => {
      state.ensemble = v;
    },
    setModels: (v) => {
      state.models = v;
    },
    setAfd: (v) => {
      state.afd = v;
    },
    setConvective: (v) => {
      state.convective = v;
    },
    setWinterMap: (v) => {
      state.winterMap = v;
    },
    setClimate: (v) => {
      state.climate = v;
    },
    setClientErrors: (v) => {
      state.clientErrors = v;
    },
    setFailedAreas: (v) => {
      state.failedAreas = v;
    },
    setLoading: (v) => {
      state.loading = v;
    },
    setRefreshing: (v) => {
      state.refreshing = v;
    },
    setLastUpdatedAt: (v) => {
      state.lastUpdatedAt = v;
    },
  };
  return { state, targets };
}

function makeCityPayloads(loc: LocationConfig, stationId: string) {
  const base = {
    lat: loc.lat,
    lon: loc.lon,
    timezone: loc.timezone,
    degradedSources: [],
    fetchedAt: ISO,
  };
  const dryW = makeWindow(0, 0, 0);
  const spread = {
    primaryStationId: stationId,
    reportingStations: 1,
    totalStations: 1,
    tempMinF: 40,
    tempMaxF: 40,
    tempSpreadF: 0,
    maxGustMph: null,
  };
  return {
    alerts: {
      location: `${loc.name}, ${loc.state}`,
      alerts: [],
      degradedSources: [],
      fetchedAt: ISO,
    } satisfies Api.AlertsApiResponse,
    observations: {
      location: `${loc.name}, ${loc.state}`,
      observations: [],
      spread,
      alerts: [],
      degradedSources: [],
      fetchedAt: ISO,
    } satisfies Api.ObservationsApiResponse,
    forecast: {
      ...base,
      sourceModel: "NBM",
      daily: [],
      hourly: [],
    } satisfies Api.ForecastApiResponse,
    ensemble: {
      ...base,
      totalMembers: 100,
      modelCounts: MODEL_COUNTS,
      windows: { h24: dryW, h48: dryW, h72: dryW },
      hourly: [],
    } satisfies Api.EnsembleApiResponse,
    models: {
      ...base,
      times: [],
      models: [],
      primarySeries: null,
      winter: null,
    } satisfies Api.ModelsApiResponse,
    afd: {
      afd: {
        productId: `afd-${loc.nwsOffice}`,
        issuingOffice: loc.nwsOffice,
        issuedAt: ISO,
        forecaster: loc.nwsOffice,
        keyMessages: `${loc.name} discussion`,
        shortTerm: null,
        longTerm: null,
        discussion: null,
        aviation: null,
        sections: [],
        rawText: `${loc.name} discussion`,
      },
      degradedSources: [],
      fetchedAt: ISO,
    } satisfies Api.AfdApiResponse,
    convective: {
      lat: loc.lat,
      lon: loc.lon,
      spcDay1Category: "NONE",
      spcOutlooks: [],
      spcDay1GeoJson: null,
      localStormReports: [],
      nexradFrames: [],
      degradedSources: [],
      fetchedAt: ISO,
    } satisfies Api.ConvectiveApiResponse,
    winterMap: {
      fetchedAt: ISO,
      activePwpfDay: 3,
      activeChartDay: 3,
      pwpfBands: [],
      wsoBands: [],
      chartPrecip: [],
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
    } satisfies Api.WinterMapApiResponse,
    climate: {
      climate: {
        stationId,
        stationName: `${loc.name} Climate`,
        dateLabel: "Dec 17",
        isoDate: "2026-12-17",
        normalHighF: 35,
        normalLowF: 20,
        recordHighF: 60,
        recordHighYear: 2001,
        recordLowF: -10,
        recordLowYear: 1983,
        periodStartYear: 1890,
      },
      degradedSources: [],
      fetchedAt: ISO,
    } satisfies Api.ClimateApiResponse,
  };
}

function pickEndpoint<T>(url: string, src: ReturnType<typeof makeCityPayloads>): T {
  if (url.includes("/alerts?")) return src.alerts as T;
  if (url.includes("/observations?")) return src.observations as T;
  if (url.includes("/forecast?")) return src.forecast as T;
  if (url.includes("/ensemble?")) return src.ensemble as T;
  if (url.includes("/models?")) return src.models as T;
  if (url.includes("/afd?")) return src.afd as T;
  if (url.includes("/convective?")) return src.convective as T;
  if (url.includes("/winter-map?")) return src.winterMap as T;
  return src.climate as T;
}

describe("dashboard loader progressive settling, refresh preservation & race guards", () => {
  it("clears prior city on partial failure and prevents out-of-order city switch overwrites", async () => {
    const mplsData = makeCityPayloads(MINNEAPOLIS_LOCATION, "MSPthr");
    const denverData = makeCityPayloads(DENVER, "KDEN");
    const seattleData = makeCityPayloads(SEATTLE, "KSEA");

    const { state, targets } = createMockDashboardState();
    let failDenver = false;
    const partialFetcher: DashboardFetcher = async <T>(url: string) => {
      const isMpls = url.includes("office=MPX") || url.includes("lat=44.9778");
      if (!isMpls && failDenver && (url.includes("/afd?") || url.includes("/climate?"))) {
        throw new Error("HTTP 502");
      }
      return pickEndpoint<T>(url, isMpls ? mplsData : denverData);
    };
    const loader = createDashboardLoader(targets, partialFetcher);
    expect(
      await loader.loadAll(MINNEAPOLIS_LOCATION, { eagerDeferred: true, useCache: false })
    ).toBe(true);
    expect([state.afd?.afd?.issuingOffice, state.climate?.climate.stationId]).toEqual([
      "MPX",
      "MSPthr",
    ]);

    failDenver = true;
    expect(await loader.loadAll(DENVER, { eagerDeferred: true, useCache: false })).toBe(true);
    expect([state.observations?.location, state.afd, state.climate, state.loading]).toEqual([
      "Denver, CO",
      null,
      null,
      false,
    ]);
    expect(state.failedAreas).toEqual(expect.arrayContaining(["Discussion", "Almanac"]));

    // Race 1: Denver settles while Seattle is still pending
    const r1 = createMockDashboardState();
    const g1Den = createDeferred<void>();
    const g1Sea = createDeferred<void>();
    const l1 = createDashboardLoader(r1.targets, async <T>(url: string) => {
      const isDen = url.includes("office=BOU") || url.includes("lat=39.7392");
      await (isDen ? g1Den.promise : g1Sea.promise);
      return pickEndpoint<T>(url, isDen ? denverData : seattleData);
    });
    const p1Den = l1.loadAll(DENVER, { eagerDeferred: true, useCache: false });
    const p1Sea = l1.loadAll(SEATTLE, { eagerDeferred: true, useCache: false });
    g1Den.resolve();
    expect(await p1Den).toBe(false);
    expect([r1.state.loading, r1.state.observations, r1.state.afd]).toEqual([true, null, null]);
    g1Sea.resolve();
    expect(await p1Sea).toBe(true);
    expect([
      r1.state.loading,
      r1.state.observations?.location,
      r1.state.afd?.afd?.issuingOffice,
    ]).toEqual([false, "Seattle, WA", "SEW"]);

    // Race 2: Seattle finishes before slow Denver
    const r2 = createMockDashboardState();
    const g2Den = createDeferred<void>();
    const g2Sea = createDeferred<void>();
    const l2 = createDashboardLoader(r2.targets, async <T>(url: string) => {
      const isDen = url.includes("office=BOU") || url.includes("lat=39.7392");
      await (isDen ? g2Den.promise : g2Sea.promise);
      return pickEndpoint<T>(url, isDen ? denverData : seattleData);
    });
    const p2Den = l2.loadAll(DENVER, { eagerDeferred: true, useCache: false });
    const p2Sea = l2.loadAll(SEATTLE, { eagerDeferred: true, useCache: false });
    g2Sea.resolve();
    expect(await p2Sea).toBe(true);
    g2Den.resolve();
    expect(await p2Den).toBe(false);
    expect([
      r2.state.observations?.location,
      r2.state.afd?.afd?.issuingOffice,
      r2.state.climate?.climate.stationId,
    ]).toEqual(["Seattle, WA", "SEW", "KSEA"]);

    const dcSrc = fs.readFileSync(
      path.resolve(import.meta.dirname, "..", "src/components/DashboardClient.tsx"),
      "utf8"
    );
    expect(dcSrc).toMatch(
      /import\s+\{[^}]*createDashboardLoader[^}]*\}\s+from\s+"@\/lib\/dashboard-loader";/
    );
    expect(dcSrc).toContain("const dashboardLoader = createDashboardLoader({");
    expect(dcSrc).toMatch(/void dashboardLoader\.loadAll\(loc/);
  });

  it("settles fast endpoints independently, keeps live data onscreen on refresh, and defers secondary tabs", async () => {
    const mplsData = makeCityPayloads(MINNEAPOLIS_LOCATION, "KMSP");
    const { state, targets } = createMockDashboardState();
    const slowModels = createDeferred<void>();
    const requestedUrls: string[] = [];

    const loader = createDashboardLoader(targets, async <T>(url: string) => {
      requestedUrls.push(url);
      if (url.includes("/models?") || url.includes("/ensemble?")) {
        await slowModels.promise;
      }
      return pickEndpoint<T>(url, mplsData);
    });

    const initialLoad = loader.loadAll(MINNEAPOLIS_LOCATION, {
      activeTab: "today",
      useCache: false,
    });

    // Wait a couple microtasks so fast observations/forecast/alerts/winter-map settle before slow models
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(state.observations?.location).toBe("Minneapolis, MN");
    expect(state.forecast?.sourceModel).toBe("NBM");
    expect(state.loading).toBe(false);
    expect(state.refreshing).toBe(true);
    // Forecast carries NWS grid params while dry Today loads skip winterMap completely
    expect(requestedUrls.some((u) => u.includes("/forecast?") && u.includes("office=MPX"))).toBe(
      true
    );
    expect(requestedUrls.some((u) => u.includes("/winter-map?"))).toBe(false);
    // Secondary tabs (convective, winterMap, afd, climate) remain deferred on dry initial Today load
    expect(requestedUrls.some((u) => u.includes("/convective?"))).toBe(false);
    expect(requestedUrls.some((u) => u.includes("/afd?"))).toBe(false);

    // Switching to Radar triggers convective and winterMap immediately without double-fetching
    loader.ensureTabLoaded("radar");
    await Promise.resolve();
    await Promise.resolve();
    expect(requestedUrls.some((u) => u.includes("/convective?"))).toBe(true);
    expect(requestedUrls.filter((u) => u.includes("/winter-map?"))).toHaveLength(1);
    expect(state.winterMap?.pointOdds.snow4PctRange).toBe("40–69%");
    expect(state.convective?.spcDay1Category).toBe("NONE");

    slowModels.resolve();
    expect(await initialLoad).toBe(true);
    expect(state.refreshing).toBe(false);

    // Refreshing the same location keeps live data onscreen (no skeleton wipe)
    const refreshGate = createDeferred<void>();
    const refreshLoader = createDashboardLoader(targets, async <T>(url: string) => {
      await refreshGate.promise;
      return pickEndpoint<T>(url, mplsData);
    });
    // Prime city id cleanly then test preserveData refresh
    refreshGate.resolve();
    await refreshLoader.loadAll(MINNEAPOLIS_LOCATION, { eagerDeferred: true, useCache: false });

    const holdRefresh = createDeferred<void>();
    const holdingLoader = createDashboardLoader(targets, async <T>(url: string) => {
      if (state.observations) await holdRefresh.promise;
      return pickEndpoint<T>(url, mplsData);
    });
    const pPrime = holdingLoader.loadAll(MINNEAPOLIS_LOCATION, {
      preserveData: true,
      useCache: false,
    });
    // Because state.observations already exists and we load same city after priming:
    holdRefresh.resolve();
    await pPrime;

    const holdSecond = createDeferred<void>();
    let blockNext = false;
    const preserveState = createMockDashboardState();
    const preserveLoader = createDashboardLoader(preserveState.targets, async <T>(url: string) => {
      if (blockNext) await holdSecond.promise;
      return pickEndpoint<T>(url, mplsData);
    });
    await preserveLoader.loadAll(MINNEAPOLIS_LOCATION, { eagerDeferred: true, useCache: false });
    expect(preserveState.state.observations?.location).toBe("Minneapolis, MN");

    blockNext = true;
    const pRefresh = preserveLoader.loadAll(MINNEAPOLIS_LOCATION, {
      preserveData: true,
      useCache: false,
    });
    // Immediately after starting refresh, live data remains onscreen and loading stays false!
    expect(preserveState.state.observations?.location).toBe("Minneapolis, MN");
    expect(preserveState.state.forecast?.sourceModel).toBe("NBM");
    expect(preserveState.state.loading).toBe(false);
    expect(preserveState.state.refreshing).toBe(true);
    holdSecond.resolve();
    await pRefresh;
    expect(preserveState.state.refreshing).toBe(false);
    loader.abort();
    preserveLoader.abort();
  });

  it("distinguishes minor partial degradation from primary outage and parses shareable URL state", () => {
    const minorOnly = classifyDegradation([], {
      alerts: null,
      observations: {
        location: "Minneapolis, MN",
        observations: [
          {
            stationId: "KMSP",
            stationName: "MSP",
            role: "primary",
            observedAt: ISO,
            tempF: 32,
            dewpointF: 20,
            windMph: 8,
            windGustMph: null,
            windDirDeg: 300,
            pressureHpa: 1015,
            visibilityMi: 10,
            textDescription: "Clear",
            status: "ok",
          },
          {
            stationId: "KFCM",
            stationName: "Flying Cloud",
            role: "reliever",
            observedAt: null,
            tempF: null,
            dewpointF: null,
            windMph: null,
            windGustMph: null,
            windDirDeg: null,
            pressureHpa: null,
            visibilityMi: null,
            textDescription: null,
            status: "degraded",
          },
        ],
        spread: {
          primaryStationId: "KMSP",
          tempMinF: 32,
          tempMaxF: 32,
          tempSpreadF: 0,
          maxGustMph: null,
          reportingStations: 1,
          totalStations: 2,
        },
        alerts: [],
        degradedSources: ["NWS KFCM (HTTP 503)"],
        fetchedAt: ISO,
      },
      forecast: null,
      ensemble: null,
      models: null,
      convective: null,
      afd: null,
      climate: null,
    });
    expect(minorOnly.primaryOutages).toEqual([]);
    expect(minorOnly.minorNotes).toEqual(["1 nearby station offline"]);

    expect(parseWeatherUrlParams("?lat=39.7392&lon=-104.9903&tab=radar")).toEqual({
      lat: 39.7392,
      lon: -104.9903,
      tab: "radar",
    });
    expect(parseWeatherUrlParams("?lat=999&lon=0&tab=bogus")).toEqual({
      lat: null,
      lon: null,
      tab: null,
    });
    expect(buildWeatherUrl("/", DENVER, "models")).toBe("/?lat=39.7392&lon=-104.9903&tab=models");

    const nowMs = Date.parse("2026-12-17T12:30:00Z");
    expect(formatRelativeAge(nowMs - 20_000, nowMs)).toBe("just now");
    expect(formatRelativeAge(nowMs - 15 * 60_000, nowMs)).toBe("15m ago");
    expect(formatRelativeAge(nowMs - 3 * 3_600_000, nowMs)).toBe("3h ago");

    const sorted = sortAlertsBySeverity([
      {
        id: "1",
        event: "Wind Advisory",
        severity: "Minor",
        headline: null,
        description: null,
        instruction: null,
        onset: null,
        expires: null,
        senderName: null,
        geometry: null,
      },
      {
        id: "2",
        event: "Severe Thunderstorm Warning",
        severity: "Severe",
        headline: null,
        description: null,
        instruction: null,
        onset: null,
        expires: null,
        senderName: null,
        geometry: null,
      },
      {
        id: "3",
        event: "Tornado Warning",
        severity: "Extreme",
        headline: null,
        description: null,
        instruction: null,
        onset: null,
        expires: null,
        senderName: null,
        geometry: null,
      },
    ]);
    expect(sorted.map((a) => a.event)).toEqual([
      "Tornado Warning",
      "Severe Thunderstorm Warning",
      "Wind Advisory",
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("does not resurrect >24h expired dashboard cache on partial write and evicts oldest entries on QuotaExceededError", () => {
    const store = new Map<string, string>();
    let failFirstWriteForKey: string | null = null;
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (failFirstWriteForKey === k) {
          failFirstWriteForKey = null;
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        }
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    } as unknown as Storage;

    vi.stubGlobal("window", { localStorage: fakeStorage });

    const t0 = Date.parse("2026-12-15T12:00:00Z");
    const denverData = makeCityPayloads(DENVER, "KDEN");
    writeDashboardCache("denver-co", { observations: denverData.observations }, t0);
    expect(
      readDashboardCache("denver-co", 24 * 60 * 60_000, t0 + 1000)?.observations
    ).not.toBeNull();

    // After 25h (>24h), writing a fresh alerts patch must NOT resurrect expired observations
    const tExpired = t0 + 25 * 60 * 60_000;
    writeDashboardCache("denver-co", { alerts: denverData.alerts }, tExpired);
    const refreshed = readDashboardCache("denver-co", 24 * 60 * 60_000, tExpired + 1000);
    expect(refreshed?.alerts).not.toBeNull();
    expect(refreshed?.observations).toBeNull();

    // Populate 3 indexed cities (newest -> oldest: city-c, city-b, city-a)
    store.clear();
    writeDashboardCache("city-a", { alerts: denverData.alerts }, t0);
    writeDashboardCache("city-b", { alerts: denverData.alerts }, t0 + 1000);
    writeDashboardCache("city-c", { alerts: denverData.alerts }, t0 + 2000);

    // Trigger QuotaExceededError on writing city-d -> oldest (city-a) is evicted & retry succeeds
    failFirstWriteForKey = "weather:swr-cache:v2:city-d";
    writeDashboardCache("city-d", { alerts: denverData.alerts }, t0 + 3000);

    expect(store.has("weather:swr-cache:v2:city-a")).toBe(false);
    expect(store.has("weather:swr-cache:v2:city-c")).toBe(true);
    expect(store.has("weather:swr-cache:v2:city-d")).toBe(true);
  });

  it("matches saved candidates before isNearMinneapolis fallback and guards history.replaceState errors", () => {
    const suburb: LocationConfig = {
      ...MINNEAPOLIS_LOCATION,
      id: "st-anthony-mn",
      name: "St. Anthony",
      lat: 44.995,
      lon: -93.24,
    };

    // Suburb is within 0.05° of Minneapolis (isNearMinneapolis === true), yet saved candidate wins
    const matched = findMatchingLocation(44.995, -93.24, [MINNEAPOLIS_LOCATION, suburb]);
    expect(matched?.id).toBe("st-anthony-mn");

    // Without a saved candidate nearby, Minneapolis fallback still applies within 0.05°
    const fallback = findMatchingLocation(44.995, -93.24, [DENVER]);
    expect(fallback?.id).toBe(MINNEAPOLIS_LOCATION.id);

    vi.stubGlobal("window", {
      location: { pathname: "/", search: "" },
      history: {
        replaceState: () => {
          throw new DOMException("SecurityError", "SecurityError");
        },
      },
    });
    expect(() => syncWeatherUrl(DENVER, "radar")).not.toThrow();
  });

  it("tracks per-endpoint pending state when observations settle before forecast and preserves usable forecast on degraded refresh", async () => {
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    } as unknown as Storage;
    vi.stubGlobal("window", { localStorage: fakeStorage });

    const mplsData = makeCityPayloads(MINNEAPOLIS_LOCATION, "KMSP");
    const usableForecast: Api.ForecastApiResponse = {
      ...mplsData.forecast,
      daily: [
        {
          date: "2026-12-22",
          weatherCode: 73,
          tempMaxF: 32,
          tempMinF: 18,
          feelsLikeMaxF: 25,
          feelsLikeMinF: 10,
          precipProbMaxPct: 90,
          precipSumIn: 0.4,
          snowfallSumIn: 4,
          windMaxMph: 20,
          windGustMaxMph: 35,
          windDirDominantDeg: 320,
          uvIndexMax: 1,
          cloudCoverMeanPct: 100,
          sunrise: null,
          sunset: null,
        },
      ],
    };
    const emptyDegradedForecast: Api.ForecastApiResponse = {
      ...mplsData.forecast,
      daily: [],
      hourly: [],
      degradedSources: ["10-Day Forecast (HTTP 429 Too Many Requests)"],
    };

    // Sanitize already-poisoned localStorage entries and refuse overwriting usable cached forecasts
    const t0 = Date.parse("2026-12-22T12:00:00Z");
    writeDashboardCache("minneapolis-mn", { forecast: emptyDegradedForecast }, t0);
    expect(readDashboardCache("minneapolis-mn", 24 * 60 * 60_000, t0 + 1000)?.forecast).toBeNull();

    writeDashboardCache("minneapolis-mn", { forecast: usableForecast }, t0 + 2000);
    writeDashboardCache("minneapolis-mn", { forecast: emptyDegradedForecast }, t0 + 3000);
    expect(
      readDashboardCache("minneapolis-mn", 24 * 60 * 60_000, t0 + 4000)?.forecast?.daily
    ).toHaveLength(1);

    // Track pendingEndpoints when observations finish before forecast
    const { state, targets } = createMockDashboardState();
    let latestPending = new Set<string>();
    const forecastGate = createDeferred<void>();
    const bypassCalls: boolean[] = [];
    let serveDegradedForecast = false;

    const loader = createDashboardLoader(
      {
        ...targets,
        setPendingEndpoints: (next) => {
          latestPending = new Set(next);
        },
      },
      async <T>(url: string, _signal?: AbortSignal, opts?: { readonly bypassCache?: boolean }) => {
        if (url.includes("/forecast?")) {
          bypassCalls.push(Boolean(opts?.bypassCache));
          await forecastGate.promise;
          return (serveDegradedForecast ? emptyDegradedForecast : usableForecast) as T;
        }
        return pickEndpoint<T>(url, mplsData);
      }
    );

    const pLoad = loader.loadAll(MINNEAPOLIS_LOCATION, { activeTab: "today", useCache: false });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    // Observations settled (global loading flipped false), yet forecast is still marked pending!
    expect(state.loading).toBe(false);
    expect(state.forecast).toBeNull();
    expect(latestPending.has("forecast")).toBe(true);

    forecastGate.resolve();
    await pLoad;
    expect(latestPending.has("forecast")).toBe(false);
    expect(state.forecast?.daily).toHaveLength(1);
    expect(bypassCalls).toEqual([false]);

    // Manual preserveData refresh bypasses browser cache and keeps usable forecast onscreen if upstream degrades
    serveDegradedForecast = true;
    await loader.loadAll(MINNEAPOLIS_LOCATION, {
      preserveData: true,
      activeTab: "today",
      useCache: false,
    });
    expect(bypassCalls).toEqual([false, true]);
    expect(state.forecast?.daily).toHaveLength(1);
    expect(state.forecast?.degradedSources).toEqual([
      "10-Day Forecast (HTTP 429 Too Many Requests)",
    ]);
    loader.abort();
  });
});
