import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getClimateRoute } from "@/app/api/weather/climate/route";
import { MINNEAPOLIS_LOCATION, type LocationConfig } from "@/lib/config/locations";
import {
  createDashboardLoader,
  type DashboardFetcher,
  type DashboardLoadTargets,
} from "@/lib/dashboard-loader";
import type * as Api from "@/lib/types/dashboard";
import { fetchDailyClimateForLocation } from "@/providers/acis/client";
import { hasSpcOutlookPolygons } from "@/providers/iem/client";
import { buildMeteorologicalSnapshot } from "@/services/ai-context";
import { buildPercentileBand, type WindowAgreementSummary } from "@/services/ensemble-stats";
import { deconstructPop } from "@/services/pop-deconstruct";

const ISO = "2026-12-17T12:00:00Z";
const RING = [[[-94, 44], [-93, 44], [-93, 45], [-94, 44]]];
const MODEL_COUNTS = { gfs_seamless: 30, ecmwf_ifs025: 50, icon_seamless: 20 };

const DENVER: LocationConfig = {
  id: "denver-co", name: "Denver", state: "CO", lat: 39.7392, lon: -104.9903,
  timezone: "America/Denver", nwsOffice: "BOU", nwsGridX: 62, nwsGridY: 60, nexradSite: "KFTG",
  stations: [{ id: "KDEN", name: "Denver Intl", lat: 39.86, lon: -104.67, role: "primary" }],
};

const SEATTLE: LocationConfig = {
  id: "seattle-wa", name: "Seattle", state: "WA", lat: 47.6062, lon: -122.3321,
  timezone: "America/Los_Angeles", nwsOffice: "SEW", nwsGridX: 124, nwsGridY: 67, nexradSite: "KATX",
  stations: [{ id: "KSEA", name: "Seattle-Tacoma", lat: 47.45, lon: -122.31, role: "primary" }],
};

function makeWindow(agreementPct: number, p50: number, p90: number): WindowAgreementSummary {
  return {
    hours: 24, totalMembers: 100, validMembers: 100, wetMembers: agreementPct, agreementPct,
    qpfIn: buildPercentileBand([0, 0, p50]),
    conditionalQpfIn: { p10: p50 * 0.5, p50, p90, min: p50 * 0.4, max: p90 * 1.1, validMembers: agreementPct },
    snowIn: buildPercentileBand([0]),
    conditionalSnowIn: buildPercentileBand([]),
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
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
    setObservations: (v) => { state.observations = v; },
    setForecast: (v) => { state.forecast = v; },
    setEnsemble: (v) => { state.ensemble = v; },
    setModels: (v) => { state.models = v; },
    setAfd: (v) => { state.afd = v; },
    setConvective: (v) => { state.convective = v; },
    setClimate: (v) => { state.climate = v; },
    setClientErrors: (v) => { state.clientErrors = v; },
    setFailedAreas: (v) => { state.failedAreas = v; },
    setLoading: (v) => { state.loading = v; },
  };
  return { state, targets };
}

function makeCityPayloads(loc: LocationConfig, stationId: string) {
  const base = { lat: loc.lat, lon: loc.lon, timezone: loc.timezone, degradedSources: [], fetchedAt: ISO };
  const dryW = makeWindow(0, 0, 0);
  const spread = {
    primaryStationId: stationId, reportingStations: 1, totalStations: 1,
    tempMinF: 40, tempMaxF: 40, tempSpreadF: 0, maxGustMph: null,
  };
  return {
    observations: {
      location: `${loc.name}, ${loc.state}`, observations: [], spread, alerts: [], degradedSources: [], fetchedAt: ISO,
    } satisfies Api.ObservationsApiResponse,
    forecast: { ...base, sourceModel: "NBM", daily: [], hourly: [] } satisfies Api.ForecastApiResponse,
    ensemble: {
      ...base, totalMembers: 100, modelCounts: MODEL_COUNTS,
      windows: { h24: dryW, h48: dryW, h72: dryW }, hourly: [],
    } satisfies Api.EnsembleApiResponse,
    models: { ...base, times: [], models: [], primarySeries: null, winter: null } satisfies Api.ModelsApiResponse,
    afd: {
      afd: {
        productId: `afd-${loc.nwsOffice}`, issuingOffice: loc.nwsOffice, issuedAt: ISO, forecaster: loc.nwsOffice,
        keyMessages: `${loc.name} discussion`, shortTerm: null, longTerm: null,
        discussion: null, aviation: null, sections: [], rawText: `${loc.name} discussion`,
      },
      degradedSources: [], fetchedAt: ISO,
    } satisfies Api.AfdApiResponse,
    convective: {
      lat: loc.lat, lon: loc.lon, spcDay1Category: "NONE", spcOutlooks: [], spcDay1GeoJson: null,
      localStormReports: [], nexradFrames: [], degradedSources: [], fetchedAt: ISO,
    } satisfies Api.ConvectiveApiResponse,
    climate: {
      climate: {
        stationId, stationName: `${loc.name} Climate`, dateLabel: "Dec 17", isoDate: "2026-12-17",
        normalHighF: 35, normalLowF: 20, recordHighF: 60, recordHighYear: 2001,
        recordLowF: -10, recordLowYear: 1983, periodStartYear: 1890,
      },
      degradedSources: [], fetchedAt: ISO,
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

describe("Tier 5 Adversarial Hardening — C2-5 through C2-8", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("C2-5: hasSpcOutlookPolygons rejects null/empty/non-finite geometries and accepts drawable ones", () => {
    const fc = (geometry: unknown, properties: Record<string, unknown> = { LABEL: "SLGT" }) => ({
      type: "FeatureCollection",
      features: [{ type: "Feature", geometry, properties }],
    });

    expect(hasSpcOutlookPolygons(fc(null))).toBe(false);
    expect(hasSpcOutlookPolygons(fc({ type: "Polygon", coordinates: [] }))).toBe(false);
    expect(hasSpcOutlookPolygons(fc({ type: "Polygon", coordinates: [[]] }))).toBe(false);
    expect(hasSpcOutlookPolygons(fc({ type: "Polygon", coordinates: [[[]]] }))).toBe(false);
    expect(hasSpcOutlookPolygons(fc({ type: "GeometryCollection", geometries: [] }))).toBe(false);
    expect(
      hasSpcOutlookPolygons(
        fc({ type: "GeometryCollection", geometries: [null, { type: "Polygon", coordinates: [] }] })
      )
    ).toBe(false);
    expect(
      hasSpcOutlookPolygons(
        fc({
          type: "Polygon",
          coordinates: [[[Number.NaN, 44], [Number.POSITIVE_INFINITY, 45], ["-94", "44"]]],
        })
      )
    ).toBe(false);
    expect(hasSpcOutlookPolygons(fc({ type: "Polygon", coordinates: RING }, { LABEL: "NONE" }))).toBe(false);

    expect(hasSpcOutlookPolygons(fc({ type: "Polygon", coordinates: RING }, { LABEL: "MRGL" }))).toBe(true);
    expect(hasSpcOutlookPolygons(fc({ type: "MultiPolygon", coordinates: [RING] }, { LABEL: "SLGT" }))).toBe(true);
    expect(
      hasSpcOutlookPolygons(
        fc({ type: "GeometryCollection", geometries: [{ type: "Polygon", coordinates: RING }] }, { LABEL: "TSTM" })
      )
    ).toBe(true);
  });

  it("C2-6: deconstructPop & AI context stay regime='dry' for 0–14% (incl. dry capped-CAPE) and switch at 15%", () => {
    for (const agreement of [0, 10, 12, 14]) {
      const res = deconstructPop({
        window24h: makeWindow(agreement, 0, 0),
        rainMm: [0, 0],
        showersMm: [0, 0],
        capeJKg: agreement === 12 ? [1200, 1400] : [0, 0],
        pressureMslHpa: [1018, 1018, 1018, 1018, 1018, 1018, 1018],
      });
      expect([res.storyType, res.headline, res.regime]).toEqual([
        "dry-high-confidence", "Dry next 24 hours", "dry",
      ]);
    }

    const w12 = makeWindow(12, 0, 0);
    const snap = buildMeteorologicalSnapshot({
      location: DENVER,
      observations: null,
      ensemble: {
        lat: DENVER.lat, lon: DENVER.lon, timezone: DENVER.timezone,
        totalMembers: 100, modelCounts: MODEL_COUNTS,
        windows: { h24: w12, h48: w12, h72: w12 }, hourly: [], degradedSources: [], fetchedAt: ISO,
      },
      models: {
        lat: DENVER.lat, lon: DENVER.lon, timezone: DENVER.timezone,
        times: [], models: [], winter: null, degradedSources: [], fetchedAt: ISO,
        primarySeries: {
          sourceModel: "NBM", times: ["2026-12-17T12:00", "2026-12-17T13:00"],
          temp2mC: [28, 30], temp850C: [18, 19], freezingLevelM: [4500, 4600],
          precipMm: [0, 0], rainMm: [0, 0], showersMm: [0, 0], snowfallCm: [0, 0],
          capeJKg: [1200, 1400], pressureMslHpa: [1015, 1015], windGustsMph: [10, 12],
        },
      },
      afd: null, convective: null, degradedSources: [],
    });
    expect(snap).toContain("Dry next 24 hours | Regime: dry");
    expect(snap).not.toContain("Dry next 24 hours | Regime: stratiform-synoptic");
    expect(snap).not.toContain("Dry next 24 hours | Regime: organized-convective");

    const at15 = deconstructPop({
      window24h: makeWindow(15, 0.08, 0.12),
      rainMm: [1, 1], showersMm: [0, 0], capeJKg: [0, 0],
      pressureMslHpa: [1016, 1016, 1016, 1016, 1016, 1016, 1016],
    });
    expect([at15.storyType, at15.regime]).toEqual(["light-scattered-cells", "stratiform-synoptic"]);
  });

  it("C2-7: fetchDailyClimateForLocation avoids MSPthr fallback for Miami and preserves Minneapolis MSPthr", async () => {
    const emptySpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ meta: [] }));
    const miamiEmpty = await fetchDailyClimateForLocation({
      lat: 25.7617, lon: -80.1918, timezone: "America/New_York", now: new Date(ISO),
    });
    expect(miamiEmpty.climate.stationId).toBe("");
    expect(miamiEmpty.climate.stationId).not.toBe("MSPthr");
    expect([miamiEmpty.climate.normalHighF, miamiEmpty.climate.recordHighF]).toEqual([null, null]);
    expect(miamiEmpty.degradedSources).toContain("ACIS Climate Station (unavailable)");
    expect(emptySpy).toHaveBeenCalledTimes(1);

    const miamiSnap = buildMeteorologicalSnapshot({
      location: { ...DENVER, id: "miami-fl", name: "Miami", state: "FL", nwsOffice: "MFL" },
      observations: null, ensemble: null, models: null, afd: null, convective: null,
      climate: miamiEmpty, degradedSources: miamiEmpty.degradedSources,
    });
    expect(miamiSnap).not.toContain("[DAILY CLIMATOLOGY & RECORDS");
    expect(miamiSnap).not.toContain("MSPthr");
    expect(miamiSnap).toContain("ACIS Climate Station (unavailable)");

    vi.restoreAllMocks();
    const errSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("Down", { status: 503 }));
    const miami503 = await fetchDailyClimateForLocation({
      lat: 25.7617, lon: -80.1918, timezone: "America/New_York", now: new Date(ISO),
    });
    expect([miami503.climate.stationId, miami503.climate.normalHighF, miami503.climate.recordHighF]).toEqual([
      "", null, null,
    ]);
    expect(miami503.degradedSources.length).toBeGreaterThan(0);
    expect(errSpy).toHaveBeenCalledTimes(1);

    const routeRes = await getClimateRoute(
      new Request("http://localhost/api/weather/climate?lat=25.7617&lon=-80.1918&tz=America/New_York")
    );
    const routeBody = (await routeRes.json()) as Api.ClimateApiResponse;
    expect(routeBody.climate.stationId).toBe("");
    expect(routeBody.degradedSources.length).toBeGreaterThan(0);

    vi.restoreAllMocks();
    let call = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      call += 1;
      if (call === 1) {
        return Response.json({ meta: { name: "MINNEAPOLIS ST PAUL AREA" }, data: [["2026-12-17", "26.0", "11.0"]] });
      }
      return Response.json({ data: [["1939-12-17", "55", "30"]] });
    });
    const mpls = await fetchDailyClimateForLocation({
      lat: MINNEAPOLIS_LOCATION.lat, lon: MINNEAPOLIS_LOCATION.lon,
      timezone: MINNEAPOLIS_LOCATION.timezone, now: new Date(ISO),
    });
    expect([mpls.climate.stationId, mpls.climate.normalHighF, mpls.degradedSources.length]).toEqual(["MSPthr", 26, 0]);
  });

  it("C2-8: dashboard loader clears prior city on partial failure and guards out-of-order city switches", async () => {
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
    expect([state.afd?.afd?.issuingOffice, state.climate?.climate.stationId]).toEqual(["MPX", "MSPthr"]);

    failDenver = true;
    expect(await loader.loadAll(DENVER)).toBe(true);
    expect([state.observations?.location, state.afd, state.climate, state.loading]).toEqual([
      "Denver, CO", null, null, false,
    ]);
    expect(state.failedAreas).toEqual(expect.arrayContaining(["Discussion", "Almanac"]));

    // Race 1: Denver settles while Seattle is still pending -> must NOT overwrite or drop loading=true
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
    expect([r1.state.loading, r1.state.observations?.location, r1.state.afd?.afd?.issuingOffice]).toEqual([
      false, "Seattle, WA", "SEW",
    ]);

    // Race 2: Seattle finishes before Denver -> slow Denver must NOT overwrite Seattle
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
    expect([r2.state.observations?.location, r2.state.afd?.afd?.issuingOffice, r2.state.climate?.climate.stationId])
      .toEqual(["Seattle, WA", "SEW", "KSEA"]);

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
