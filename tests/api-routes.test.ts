import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getAfd } from "@/app/api/weather/afd/route";
import { GET as getAlerts } from "@/app/api/weather/alerts/route";
import { GET as getConvective } from "@/app/api/weather/convective/route";
import { GET as getEnsemble } from "@/app/api/weather/ensemble/route";
import { GET as getForecast } from "@/app/api/weather/forecast/route";
import { GET as getModels } from "@/app/api/weather/models/route";
import { GET as getObservations } from "@/app/api/weather/observations/route";
import { GET as getWinterMap } from "@/app/api/weather/winter-map/route";
import type { LocationConfig } from "@/lib/config/locations";
import type {
  AlertsApiResponse,
  ObservationsApiResponse,
  WinterMapApiResponse,
} from "@/lib/types/dashboard";
import { clearAllServerCaches } from "@/services/application/server-cache";
import { DEGRADED_CACHE_CONTROL } from "@/services/application/weather-loaders";
import { buildMeteorologicalSnapshot } from "@/services/domain/ai-context";

const MIAMI_NO_STATIONS: LocationConfig = {
  id: "miami-fl",
  name: "Miami",
  state: "FL",
  lat: 25.7617,
  lon: -80.1918,
  timezone: "America/New_York",
  nwsOffice: "MFL",
  nwsGridX: 110,
  nwsGridY: 50,
  nexradSite: "KAMX",
  stations: [],
};

describe("weather API route handlers (mocked upstream fetch)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearAllServerCaches();
  });

  it("rejects out-of-bounds coordinates with 400", async () => {
    const res = await getEnsemble(
      new Request("http://localhost/api/weather/ensemble?lat=99&lon=200")
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("Invalid coordinates");
  });

  it("handles partial failure in /api/weather/observations with short degraded TTL instead of no-store", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/stations/KMSP/")) {
        return new Response(
          JSON.stringify({
            properties: {
              timestamp: "2026-11-20T14:53:00Z",
              textDescription: "Light Snow",
              temperature: { value: -2.0 },
              dewpoint: { value: -4.0 },
              windSpeed: { value: 18.0, unitCode: "wmoUnit:km_h-1" },
              windGust: { value: 30.0, unitCode: "wmoUnit:km_h-1" },
              windDirection: { value: 310 },
              seaLevelPressure: { value: 101200 },
              visibility: { value: 4828 },
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("/alerts/active")) {
        return new Response(JSON.stringify({ features: [] }), { status: 200 });
      }
      return new Response("Upstream error", { status: 503 });
    });

    const res = await getObservations(new Request("http://localhost/api/weather/observations"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe(DEGRADED_CACHE_CONTROL);

    const data = (await res.json()) as {
      observations: { stationId: string; status: string; tempF: number | null }[];
      spread: { reportingStations: number; totalStations: number };
      degradedSources: string[];
    };

    expect(data.spread.reportingStations).toBe(1);
    expect(data.spread.totalStations).toBe(4);
    expect(data.observations[0]?.stationId).toBe("KMSP");
    expect(data.observations[0]?.tempF).toBe(28.4);
    expect(data.degradedSources.length).toBe(3);
  });

  it("serves fast /api/weather/alerts with short 30-45s TTL and skips alerts on observations?includeAlerts=0", async () => {
    const calledUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("/alerts/active")) {
        return Response.json({
          features: [
            {
              id: "urn:oid:tor-warn-1",
              geometry: null,
              properties: {
                event: "Tornado Warning",
                severity: "Extreme",
                headline: "Tornado Warning issued",
                description: "Take shelter immediately.",
                instruction: "Move to a basement or interior room.",
                onset: "2026-06-15T21:00:00Z",
                expires: "2026-06-15T21:45:00Z",
                senderName: "NWS Twin Cities MN",
              },
            },
          ],
        });
      }
      return Response.json({
        properties: {
          timestamp: "2026-06-15T21:00:00Z",
          textDescription: "Thunderstorm",
          temperature: { value: 24.0 },
          dewpoint: { value: 21.0 },
          windSpeed: { value: 30.0, unitCode: "wmoUnit:km_h-1" },
        },
      });
    });

    const alertRes = await getAlerts(
      new Request("http://localhost/api/weather/alerts?lat=44.9778&lon=-93.265")
    );
    expect(alertRes.status).toBe(200);
    expect(alertRes.headers.get("Cache-Control")).toBe(
      "public, max-age=30, s-maxage=45, stale-while-revalidate=60"
    );
    const alertBody = (await alertRes.json()) as AlertsApiResponse;
    expect(alertBody.alerts).toHaveLength(1);
    expect(alertBody.alerts[0]?.event).toBe("Tornado Warning");

    calledUrls.length = 0;
    const obsNoAlerts = await getObservations(
      new Request("http://localhost/api/weather/observations?includeAlerts=0")
    );
    expect(obsNoAlerts.status).toBe(200);
    expect(calledUrls.some((u) => u.includes("/alerts/active"))).toBe(false);
    const obsBody = (await obsNoAlerts.json()) as ObservationsApiResponse;
    expect(obsBody.alerts).toEqual([]);
  });

  it("skips Minneapolis stations for non-Minneapolis coords without stations while keeping NWS alerts live", async () => {
    const calledUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("/alerts/active")) {
        return Response.json({
          features: [
            {
              id: "urn:oid:miami-heat-1",
              geometry: null,
              properties: {
                event: "Heat Advisory",
                severity: "Moderate",
                headline: "Heat Advisory issued for Miami-Dade County",
                description: "Heat index values up to 107 expected.",
                instruction: "Drink plenty of fluids.",
                onset: "2026-07-15T15:00:00Z",
                expires: "2026-07-15T23:00:00Z",
                senderName: "NWS Miami FL",
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected upstream fetch: ${url}`);
    });

    const res = await getObservations(
      new Request(
        "http://localhost/api/weather/observations?lat=25.7617&lon=-80.1918&tz=America/New_York"
      )
    );
    expect(res.status).toBe(200);

    for (const mplsCode of ["KMSP", "KMIC", "KSTP", "KFCM"]) {
      expect(calledUrls.some((u) => u.includes(`/stations/${mplsCode}`))).toBe(false);
    }
    expect(calledUrls).toContain("https://api.weather.gov/alerts/active?point=25.7617,-80.1918");

    const body = (await res.json()) as ObservationsApiResponse;
    expect(body.observations).toEqual([]);
    expect(body.spread.primaryStationId).toBe("");
    expect(body.spread.totalStations).toBe(0);
    expect(body.spread.reportingStations).toBe(0);
    expect(body.degradedSources).toContain("NWS Observation Stations (unavailable)");
    expect(body.alerts).toHaveLength(1);
    expect(body.alerts[0]?.event).toBe("Heat Advisory");

    const snap = buildMeteorologicalSnapshot({
      location: MIAMI_NO_STATIONS,
      observations: body,
      ensemble: null,
      models: null,
      afd: null,
      convective: null,
      degradedSources: body.degradedSources,
    });
    expect(snap).toContain("LOCATION: Miami, FL");
    expect(snap).toContain("NWS Observation Stations (unavailable)");
    expect(snap).toContain("Heat Advisory");
    expect(snap).not.toMatch(/kmsp|kmic|kstp|kfcm|minneapolis/i);
  });

  it("fetches KMSP, KMIC, KSTP, KFCM on default no-query /api/weather/observations", async () => {
    const calledUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("/alerts/active")) return Response.json({ features: [] });
      return Response.json({
        properties: {
          timestamp: "2026-12-17T12:00:00Z",
          textDescription: "Clear",
          temperature: { value: -5.0 },
          dewpoint: { value: -10.0 },
          windSpeed: { value: 12.0, unitCode: "wmoUnit:km_h-1" },
          windGust: { value: null },
          windDirection: { value: 300 },
          seaLevelPressure: { value: 102000 },
          visibility: { value: 16093 },
        },
      });
    });

    const res = await getObservations(new Request("http://localhost/api/weather/observations"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=60");
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=180");
    for (const mplsCode of ["KMSP", "KMIC", "KSTP", "KFCM"]) {
      expect(calledUrls.some((u) => u.includes(`/stations/${mplsCode}/observations/latest`))).toBe(
        true
      );
    }

    const body = (await res.json()) as ObservationsApiResponse;
    expect(body.observations.map((o) => o.stationId)).toEqual(["KMSP", "KMIC", "KSTP", "KFCM"]);
    expect(body.spread.primaryStationId).toBe("KMSP");
    expect(body.spread.totalStations).toBe(4);
    expect(body.degradedSources).toEqual([]);
  });

  it("degrades gracefully in /api/weather/afd when NWS is unavailable", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("Service Unavailable", { status: 503 })
    );

    const res = await getAfd(new Request("http://localhost/api/weather/afd"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const data = (await res.json()) as {
      afd: unknown;
      degradedSources: string[];
    };
    expect(data.afd).toBeNull();
    expect(data.degradedSources[0]).toContain("NWS MPX AFD");
  });

  it("returns NOAA radar frames with short degraded TTL when SPC and LSR endpoints fail", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("timeout"));

    const res = await getConvective(new Request("http://localhost/api/weather/convective"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe(DEGRADED_CACHE_CONTROL);

    const data = (await res.json()) as {
      nexradFrames: {
        tileUrlTemplate: string;
        wmsLayers?: string;
        fallbackSources?: unknown[];
      }[];
      degradedSources: string[];
    };
    expect(data.nexradFrames.length).toBe(11);
    expect(data.nexradFrames[10]?.tileUrlTemplate).toContain("opengeo.ncep.noaa.gov");
    expect(data.nexradFrames[10]?.wmsLayers).toBe("conus_bref_qcd");
    expect(data.nexradFrames[10]?.fallbackSources?.length).toBeGreaterThanOrEqual(1);
    expect(data.degradedSources.length).toBe(2);
  });

  it("returns valid winter analysis from /api/weather/models with mocked Open-Meteo", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            timezone: "America/Chicago",
            hourly: {
              time: ["2026-11-20T00:00", "2026-11-20T01:00"],
              temperature_2m: [-3.0, -4.0],
              precipitation: [1.0, 2.0],
              rain: [0, 0],
              showers: [0, 0],
              snowfall: [1.2, 2.4],
              pressure_msl: [1014, 1013],
              wind_gusts_10m: [25, 30],
              cape: [0, 0],
              temperature_850hPa: [-10, -11],
              freezing_level_height: [0, 0],
            },
          }),
          { status: 200 }
        )
    );

    const res = await getModels(new Request("http://localhost/api/weather/models"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=300");
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=900");

    const data = (await res.json()) as {
      models: { status: string }[];
      winter: { dominantPType: string; estimatedSlr: number | null } | null;
    };
    expect(data.models.every((m) => m.status === "ok")).toBe(true);
    expect(data.winter?.dominantPType).toBe("all-snow");
    expect(data.winter?.estimatedSlr).toBeGreaterThan(10);
  });

  it("batches global models into 1 request outside CONUS, marks CONUS models degraded without HTTP spam, and falls back to ICON", async () => {
    const calledUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      return Response.json({
        timezone: "Pacific/Honolulu",
        hourly: {
          time: ["2026-11-20T00:00", "2026-11-20T01:00"],
          temperature_2m_gfs_seamless: [null, null],
          precipitation_gfs_seamless: [null, null],
          temperature_2m_ecmwf_ifs025: [null, null],
          precipitation_ecmwf_ifs025: [null, null],
          temperature_2m_icon_seamless: [25.0, 26.0],
          precipitation_icon_seamless: [0, 0],
          rain_icon_seamless: [0, 0],
          showers_icon_seamless: [0, 0],
          snowfall_icon_seamless: [0, 0],
          pressure_msl_icon_seamless: [1016, 1016],
          wind_gusts_10m_icon_seamless: [20, 22],
          cape_icon_seamless: [100, 120],
          temperature_850hPa_icon_seamless: [14, 14],
          freezing_level_height_icon_seamless: [4500, 4500],
        },
      });
    });

    const res = await getModels(
      new Request(
        "http://localhost/api/weather/models?lat=21.3069&lon=-157.8583&tz=Pacific/Honolulu"
      )
    );
    expect(res.status).toBe(200);
    // Outside CONUS, skips NBM & HRRR entirely and batches GFS+ECMWF+ICON into 1 HTTP call
    expect(calledUrls).toHaveLength(1);
    expect(calledUrls[0]).not.toContain("ncep_nbm_conus");
    expect(calledUrls[0]).not.toContain("ncep_hrrr_conus");

    const data = (await res.json()) as {
      models: { modelId: string; status: string }[];
      primarySeries: { sourceModel: string } | null;
      degradedSources: string[];
    };
    const byId = new Map(data.models.map((m) => [m.modelId, m.status]));
    expect(byId.get("ncep_nbm_conus")).toBe("degraded");
    expect(byId.get("ncep_hrrr_conus")).toBe("degraded");
    expect(byId.get("icon_seamless")).toBe("ok");
    expect(data.primarySeries?.sourceModel).toBe("ICON");
    // Out-of-domain CONUS models shouldn't spam degradedSources
    expect(data.degradedSources.some((s) => s.includes("NBM") || s.includes("HRRR"))).toBe(false);
  });

  it("batches CONUS models into 2 HTTP calls and computes 72h & 96h snow/QPF totals while keeping HRRR null past 48h", async () => {
    const startMs = Date.now() - 2 * 3_600_000;
    const times = Array.from({ length: 120 }, (_, i) => {
      const d = new Date(startMs + i * 3_600_000);
      return d.toISOString().slice(0, 16);
    });
    const calledUrls: string[] = [];
    const zeros = times.map(() => 0);
    const stormSnow = times.map((_, i) => (i >= 55 && i < 65 ? 2.54 : 0));
    const stormPrecip = times.map((_, i) => (i >= 55 && i < 65 ? 2.54 : 0));
    const temps = times.map(() => -4);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("models=ncep_nbm_conus") && !url.includes("gfs_seamless")) {
        return Response.json({
          timezone: "America/Chicago",
          hourly: {
            time: times,
            temperature_2m: temps,
            precipitation: stormPrecip,
            rain: zeros,
            showers: zeros,
            snowfall: stormSnow,
            pressure_msl: times.map(() => 1012),
            wind_gusts_10m: times.map(() => 35),
            cape: zeros,
          },
        });
      }
      const hourly: Record<string, unknown> = { time: times };
      for (const id of ["ncep_hrrr_conus", "gfs_seamless", "ecmwf_ifs025", "icon_seamless"]) {
        const isHrrr = id === "ncep_hrrr_conus";
        hourly[`temperature_2m_${id}`] = times.map((_, i) => (isHrrr && i >= 50 ? null : -4));
        hourly[`precipitation_${id}`] = times.map((_, i) =>
          isHrrr && i >= 50 ? null : stormPrecip[i]!
        );
        hourly[`snowfall_${id}`] = times.map((_, i) => (isHrrr && i >= 50 ? null : stormSnow[i]!));
        hourly[`rain_${id}`] = zeros;
        hourly[`showers_${id}`] = zeros;
        hourly[`pressure_msl_${id}`] = times.map(() => 1012);
        hourly[`wind_gusts_10m_${id}`] = times.map(() => 35);
        hourly[`cape_${id}`] = zeros;
        hourly[`temperature_850hPa_${id}`] = times.map(() => -10);
        hourly[`freezing_level_height_${id}`] = zeros;
      }
      return Response.json({ timezone: "America/Chicago", hourly });
    });

    const res = await getModels(new Request("http://localhost/api/weather/models"));
    expect(res.status).toBe(200);
    expect(calledUrls).toHaveLength(2);
    const data = (await res.json()) as {
      times: string[];
      models: {
        modelId: string;
        qpf48hIn: number | null;
        qpf72hIn: number | null;
        qpf96hIn: number | null;
        snow48hIn: number | null;
        snow72hIn: number | null;
        snow96hIn: number | null;
        hourlySnowIn?: (number | null)[];
      }[];
    };

    expect(data.times.length).toBeGreaterThanOrEqual(72);
    const byId = new Map(data.models.map((m) => [m.modelId, m]));
    const ecmwf = byId.get("ecmwf_ifs025")!;
    expect(ecmwf.snow72hIn).toBeGreaterThanOrEqual(8);
    expect(ecmwf.snow96hIn).toBe(10);
    expect(ecmwf.qpf96hIn).toBe(1);
    expect(ecmwf.hourlySnowIn?.length).toBeGreaterThanOrEqual(72);

    const hrrr = byId.get("ncep_hrrr_conus")!;
    // HRRR strictly caps at 48h -> 72h & 96h MUST be null, never 0
    expect(hrrr.qpf72hIn).toBeNull();
    expect(hrrr.snow72hIn).toBeNull();
    expect(hrrr.qpf96hIn).toBeNull();
    expect(hrrr.snow96hIn).toBeNull();
    expect(hrrr.hourlySnowIn?.[60]).toBeNull();
  });

  it("serves /api/weather/winter-map with 400 validation, skips regional grid when quiet, and fetches 3x3 grid when winter bands exist", async () => {
    const badRes = await getWinterMap(
      new Request("http://localhost/api/weather/winter-map?lat=99&lon=0")
    );
    expect(badRes.status).toBe(400);

    const calledUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("wpc_prob_winter_precip/MapServer/11/query")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              geometry: {
                type: "Polygon",
                coordinates: [
                  [
                    [-95, 43],
                    [-91, 43],
                    [-91, 47],
                    [-95, 47],
                    [-95, 43],
                  ],
                ],
              },
              properties: { dn: 2, outlook: "Moderate (40-69%)" },
            },
          ],
        });
      }
      if (url.includes("api.open-meteo.com/v1/forecast")) {
        return Response.json([
          {
            latitude: 44.98,
            longitude: -93.26,
            daily: {
              time: ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25"],
              snowfall_sum: [0, 0, 12.7, 0, 0],
              rain_sum: [0, 0, 0, 0, 0],
              precipitation_sum: [0, 0, 12.7, 0, 0],
            },
          },
        ]);
      }
      return Response.json({ type: "FeatureCollection", features: [] });
    });

    const okRes = await getWinterMap(
      new Request(
        "http://localhost/api/weather/winter-map?lat=44.9778&lon=-93.265&tz=America/Chicago"
      )
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Cache-Control")).toContain("s-maxage=1800");
    const body = (await okRes.json()) as WinterMapApiResponse;
    expect(body.degradedSources).toEqual([]);
    expect(body.regionalGrid).toHaveLength(1);
    expect(body.regionalGrid[0]?.snow96hIn).toBe(5);
    // Verify 3x3 (9 coordinates) regional grid instead of legacy 5x5 (25 coordinates)
    const gridUrl = calledUrls.find((u) => u.includes("api.open-meteo.com/v1/forecast"));
    expect(gridUrl).toBeDefined();
    const lats = new URL(gridUrl!).searchParams.get("latitude")?.split(",") ?? [];
    expect(lats).toHaveLength(9);
  });

  it("rejects partial, empty, or non-integer NWS gridpoint params on /api/weather/forecast with 400", async () => {
    const invalidUrls = [
      "http://localhost/api/weather/forecast?lat=39.7392&lon=-104.9903&office=BOU&gridX=62",
      "http://localhost/api/weather/forecast?lat=39.7392&lon=-104.9903&office=BOU&gridX=&gridY=60",
      "http://localhost/api/weather/forecast?lat=39.7392&lon=-104.9903&office=BOU&gridX=%20%20&gridY=60",
      "http://localhost/api/weather/forecast?lat=39.7392&lon=-104.9903&office=BOU&gridX=62.5&gridY=60",
      "http://localhost/api/weather/forecast?lat=39.7392&lon=-104.9903&office=BOU&gridX=62&gridY=501",
      "http://localhost/api/weather/forecast?lat=39.7392&lon=-104.9903&gridX=62&gridY=60",
    ];
    for (const url of invalidUrls) {
      const res = await getForecast(new Request(url));
      expect(res.status, url).toBe(400);
    }

    const calledUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("api.weather.gov/gridpoints")) {
        return Response.json({ properties: { updateTime: null } });
      }
      return Response.json({
        timezone: "America/Denver",
        daily: { time: [] },
        hourly: { time: [] },
      });
    });

    const okRes = await getForecast(
      new Request(
        "http://localhost/api/weather/forecast?lat=39.7392&lon=-104.9903&tz=America/Denver&office=BOU&gridX=62&gridY=60"
      )
    );
    expect(okRes.status).toBe(200);
    expect(calledUrls).toContain("https://api.weather.gov/gridpoints/BOU/62,60");
  });
});
