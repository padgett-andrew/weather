import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { type LocationConfig, MINNEAPOLIS_LOCATION } from "@/lib/config/locations";
import {
  createDashboardLoader,
  type DashboardFetcher,
  type DashboardLoadTargets,
} from "@/lib/dashboard-loader";
import type * as Api from "@/lib/types/dashboard";
import type { WindowAgreementSummary } from "@/lib/types/weather";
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
    observations: null as Api.ObservationsApiResponse | null,
    forecast: null as Api.ForecastApiResponse | null,
    ensemble: null as Api.EnsembleApiResponse | null,
    models: null as Api.ModelsApiResponse | null,
    afd: null as Api.AfdApiResponse | null,
    convective: null as Api.ConvectiveApiResponse | null,
    climate: null as Api.ClimateApiResponse | null,
    clientErrors: [] as string[],
    failedAreas: [] as string[],
    loading: false,
  };
  const targets: DashboardLoadTargets = {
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
  if (url.includes("/observations?")) return src.observations as T;
  if (url.includes("/forecast?")) return src.forecast as T;
  if (url.includes("/ensemble?")) return src.ensemble as T;
  if (url.includes("/models?")) return src.models as T;
  if (url.includes("/afd?")) return src.afd as T;
  if (url.includes("/convective?")) return src.convective as T;
  return src.climate as T;
}

describe("dashboard loader location switches & race guards", () => {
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
    expect(await loader.loadAll(MINNEAPOLIS_LOCATION)).toBe(true);
    expect([state.afd?.afd?.issuingOffice, state.climate?.climate.stationId]).toEqual([
      "MPX",
      "MSPthr",
    ]);

    failDenver = true;
    expect(await loader.loadAll(DENVER)).toBe(true);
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
    const p1Den = l1.loadAll(DENVER);
    const p1Sea = l1.loadAll(SEATTLE);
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
    const p2Den = l2.loadAll(DENVER);
    const p2Sea = l2.loadAll(SEATTLE);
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
    expect(dcSrc).toContain('import { createDashboardLoader } from "@/lib/dashboard-loader";');
    expect(dcSrc).toContain("const dashboardLoader = createDashboardLoader({");
    expect(dcSrc).toMatch(
      /createEffect\(\s*\(\) => activeLocation\(\),\s*\(loc\) => \{\s*void dashboardLoader\.loadAll\(loc\);/
    );
  });
});
