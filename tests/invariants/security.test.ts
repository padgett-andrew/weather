import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocationConfig, MetroStation } from "@/lib/config/locations";
import type * as Api from "@/lib/types/dashboard";
import { createWeatherApiApp } from "@/server/app";
import { formatSpcCategory, hasSpcOutlookPolygons } from "@/services/domain/convective-format";
import { shouldShowThermalProfile } from "@/services/domain/winter-metrics";

const ISO = "2026-12-15T12:00:00Z";
const DEN_GEO = { lat: 39.7392, lon: -104.9903, timezone: "America/Denver" };
const S1: MetroStation = {
  id: "KDEN",
  name: "Denver",
  lat: 39.86,
  lon: -104.67,
  role: "primary",
};
const S2: MetroStation = {
  id: "KAPA",
  name: "APA",
  lat: 39.57,
  lon: -104.85,
  role: "reliever",
};
const DENVER: LocationConfig = {
  id: "denver-co",
  name: "Denver",
  state: "CO",
  nwsOffice: "BOU",
  ...DEN_GEO,
  nwsGridX: 62,
  nwsGridY: 60,
  nexradSite: "KFTG",
  stations: [S1, S2],
};

const SEC_HEADERS = ["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy"] as const;

function expectBaselineSecurityHeaders(res: Response): void {
  expect(SEC_HEADERS.map((k) => res.headers.get(k))).toEqual(["nosniff", "DENY", "same-origin"]);
  expect(res.headers.get("Permissions-Policy")).toContain("camera=()");
  expect(res.headers.get("Strict-Transport-Security")).toBeNull();
}

function spcGeo(LABEL: string, poly = true) {
  const coords = [
    [
      [-94, 44],
      [-93, 44],
      [-93, 45],
      [-94, 44],
    ],
  ];
  const geometry = poly ? { type: "Polygon", coordinates: coords } : null;
  return {
    type: "FeatureCollection",
    features: [{ type: "Feature", geometry, properties: { LABEL } }],
  };
}

describe("HTTP security headers, caching policy, and end-to-end API safety", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("configures baseline security headers (without HSTS) and JSON 404 on API responses", async () => {
    const app = createWeatherApiApp();
    const res = await app.request("/api/health");

    expect(res.status).toBe(200);
    expectBaselineSecurityHeaders(res);

    const missing = await app.request("/api/unknown-route");
    expect(missing.status).toBe(404);
    expect(missing.headers.get("Cache-Control")).toBe("no-store");
    expect(missing.headers.get("Content-Type")).toContain("application/json");
    expectBaselineSecurityHeaders(missing);
    expect(await missing.json()).toEqual({ error: "Not found" });
  });

  it("sets Cache-Control must-revalidate and CSP on HTML routes and DOM textContent tooltips in Leaflet", async () => {
    const app = createWeatherApiApp();
    app.get("/", (c) => c.html("<!doctype html><html></html>"));
    const res = await app.request("/");

    expect(res.status).toBe(200);
    expectBaselineSecurityHeaders(res);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
    expect(res.headers.get("Content-Security-Policy")).toContain("script-src 'self'");
    expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");

    const radarSrc = fs.readFileSync(
      path.resolve(import.meta.dirname, "../..", "src/components/RadarMapInner.tsx"),
      "utf8"
    );
    expect(radarSrc).toContain("span.textContent = text");
    const tooltipArgs = [...radarSrc.matchAll(/\.bindTooltip\(\s*(\S+)/g)].map((m) => m[1]);
    expect(tooltipArgs.length).toBeGreaterThanOrEqual(5);
    for (const arg of tooltipArgs) {
      expect(arg).toMatch(/^textTooltip\(/);
    }
  });

  it("executes multi-city Denver flow preserving 0°F vs degraded null, SLGT outlook, dry cold models & location-agnostic AI prompt", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-denver-key");
    vi.stubEnv("GEMINI_MODEL", "");
    let captured = "";
    const z2 = [0, 0];
    const n = { value: null };
    const bjc = {
      properties: { timestamp: ISO, temperature: n, dewpoint: n, windSpeed: n },
    };
    const json = (d: unknown) => Response.json(d);
    const lsr = (c: [number, number], city: string, state: string, typetext: string) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: c },
      properties: {
        typetext,
        magnitude: 62,
        unit: "MPH",
        city,
        county: city,
        state,
        valid: ISO,
      },
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const u = String(input);
      if (u.includes("/stations/KDEN/")) {
        return json({
          properties: {
            timestamp: ISO,
            textDescription: "Clear",
            temperature: { value: -17.77 },
            dewpoint: { value: -23.33 },
            windSpeed: { value: 0, unitCode: "wmoUnit:km_h-1" },
          },
        });
      }
      if (u.includes("/stations/KAPA/")) return new Response("Down", { status: 503 });
      if (u.includes("/stations/KBJC/")) return json(bjc);
      if (u.includes("alerts/active")) return json({ features: [] });
      if (u.includes("spcoutlook")) return json({ outlooks: [{ day: 1, threshold: "SLGT" }] });
      if (u.includes("day1otlk_cat")) return json(spcGeo("SLGT", true));
      if (u.includes("lsr.geojson")) {
        return json({
          type: "FeatureCollection",
          features: [
            lsr([-105.0, 39.75], "Denver", "CO", "TSTM WND GST"),
            lsr([-93.26, 44.98], "Minneapolis", "MN", "SNOW"),
          ],
        });
      }
      if (u.includes("/points/39.7392,-104.9903")) {
        return json({
          properties: {
            cwa: "BOU",
            gridX: 62,
            gridY: 60,
            radarStation: "KFTG",
            timeZone: "America/Denver",
            observationStations: "https://api.weather.gov/gridpoints/BOU/62,60/stations",
            relativeLocation: { properties: { city: "Denver", state: "CO" } },
          },
        });
      }
      if (u.includes("/gridpoints/BOU/62,60/stations")) {
        return json({
          features: [
            {
              geometry: { coordinates: [-104.67, 39.86] },
              properties: { stationIdentifier: "KDEN", name: "Denver Intl" },
            },
            {
              geometry: { coordinates: [-104.85, 39.57] },
              properties: { stationIdentifier: "KAPA", name: "Centennial" },
            },
            {
              geometry: { coordinates: [-105.12, 39.91] },
              properties: { stationIdentifier: "KBJC", name: "Rocky Mtn Metro" },
            },
          ],
        });
      }
      if (u.includes("/products/types/AFD/locations/BOU")) {
        return json({
          "@graph": [
            {
              "@id": "https://api.weather.gov/products/afd-bou-1",
              id: "afd-bou-1",
              issuanceTime: ISO,
            },
          ],
        });
      }
      if (u.includes("/products/afd-bou-1")) {
        return json({
          id: "afd-bou-1",
          issuingOffice: "BOU",
          issuanceTime: ISO,
          productText: ".KEY MESSAGES...\nDry.\n&&",
        });
      }
      if (u.includes("api.open-meteo.com/v1/forecast")) {
        return json({
          timezone: "America/Denver",
          hourly: {
            time: ["2026-12-15T12:00", "2026-12-15T13:00"],
            temperature_2m: [-10, -10],
            temperature_850hPa: [-12, -12],
            freezing_level_height: z2,
            precipitation: z2,
            snowfall: z2,
          },
        });
      }
      if (u.includes("generativelanguage.googleapis.com")) {
        captured = String(init?.body ?? "");
        const text = JSON.stringify({
          bottomLine: "Cold and dry across Denver.",
          confidenceAndSpread: "All dry.",
          hazardsAndTiming: "Slight outlook; KAPA offline.",
          whatToWatch: "Lows.",
          suggestedQuestions: ["How cold?"],
        });
        return json({ candidates: [{ content: { parts: [{ text }] } }] });
      }
      return new Response("Not found", { status: 404 });
    });

    const app = createWeatherApiApp();
    const getOk = async <T>(p: string): Promise<T> => {
      const r = await app.request(p);
      expect(r.status).toBe(200);
      expectBaselineSecurityHeaders(r);
      return (await r.json()) as T;
    };

    const q = "lat=39.7392&lon=-104.9903";
    const obs = await getOk<Api.ObservationsApiResponse>(
      `/api/weather/observations?${q}&stations=KDEN,KAPA,KBJC`
    );
    expect(obs.degradedSources.length).toBeGreaterThan(0);
    const [d, a, b] = obs.observations.map((o) => [
      o.stationId,
      o.status,
      o.tempF,
      o.dewpointF,
      o.windMph,
    ]);
    expect([obs.observations.length, d]).toEqual([3, ["KDEN", "ok", 0, -10, 0]]);
    expect(a).toEqual(["KAPA", "degraded", null, null, null]);
    expect(b).toEqual(["KBJC", "ok", null, null, null]);

    const conv = await getOk<Api.ConvectiveApiResponse>(`/api/weather/convective?${q}`);
    expect(formatSpcCategory(conv.spcDay1Category)).toBe("Slight Risk");
    expect(hasSpcOutlookPolygons(conv.spcDay1GeoJson)).toBe(true);
    expect(conv.localStormReports).toHaveLength(1);
    expect(conv.localStormReports[0]?.location).toContain("Denver");

    const m = await getOk<Api.ModelsApiResponse>(`/api/weather/models?${q}&tz=America/Denver`);
    expect(m.winter).toMatchObject({ dominantPType: "dry", estimatedSlr: null });
    expect(shouldShowThermalProfile(m.winter)).toBe(false);

    const aiRes = await app.request("/api/weather/interpret", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "briefing",
        lat: DENVER.lat,
        lon: DENVER.lon,
        office: "BOU",
        timezone: "America/Denver",
        stations: ["KDEN", "KAPA", "KBJC"],
      }),
    });
    expect(aiRes.status).toBe(200);
    expect(aiRes.headers.get("Cache-Control")).toBe("no-store");
    expectBaselineSecurityHeaders(aiRes);
    const aiJson = (await aiRes.json()) as { briefing: { bottomLine: string } };
    expect(aiJson.briefing.bottomLine).toContain("Denver");
    for (const token of [
      "LOCATION: Denver, CO",
      "[LOCAL METARs]",
      "[NWS BOU AFD]",
      "Temp 0°F",
      "KAPA: degraded/unavailable",
      "KBJC: Temp unavailable, DP unavailable",
    ]) {
      expect(captured).toContain(token);
    }
    expect(captured).not.toMatch(/minneapolis|twin cities|nws mpx/i);
  });
});
