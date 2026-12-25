import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocationConfig, MetroStation } from "@/lib/config/locations";
import type * as Api from "@/lib/types/dashboard";
import {
  BASELINE_SECURITY_HEADERS,
  createWeatherApiApp,
  HTML_CSP,
  HTML_CSP_HTTP,
} from "@/server/app";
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

function expectBaselineSecurityHeaders(res: Response, expectHttps = false): void {
  for (const [header, expected] of Object.entries(BASELINE_SECURITY_HEADERS)) {
    if (!expectHttps && header === "Strict-Transport-Security") {
      expect(res.headers.get(header), "plain HTTP should omit HSTS").toBeNull();
      continue;
    }
    expect(res.headers.get(header), `header ${header}`).toBe(expected);
  }
}

function spcGeo(LABEL: string, poly = true) {
  const coords = [
    [
      [-106, 39],
      [-104, 39],
      [-104, 40.5],
      [-106, 40.5],
      [-106, 39],
    ],
  ];
  const geometry = poly ? { type: "Polygon", coordinates: coords } : null;
  return {
    type: "FeatureCollection",
    features: [{ type: "Feature", geometry, properties: { LABEL } }],
  };
}

function parseCloudflareHeadersFile(content: string): Map<string, Map<string, string>> {
  const sections = new Map<string, Map<string, string>>();
  let current: Map<string, string> | null = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (!rawLine.startsWith(" ") && !rawLine.startsWith("\t")) {
      current = new Map<string, string>();
      sections.set(trimmed, current);
      continue;
    }
    if (!current || trimmed.startsWith("!")) continue;
    const colon = trimmed.indexOf(":");
    if (colon <= 0) continue;
    current.set(trimmed.slice(0, colon).trim(), trimmed.slice(colon + 1).trim());
  }
  return sections;
}

describe("HTTP security headers, caching policy, and end-to-end API safety", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("configures baseline security headers (with HTTPS-gated HSTS & COOP), JSON 404, and structured JSON error logs", async () => {
    const app = createWeatherApiApp();
    app.get("/test-boom", () => {
      throw new Error("Simulated boom");
    });

    const res = await app.request("https://weather.apadgett.com/api/health");
    expect(res.status).toBe(200);
    expectBaselineSecurityHeaders(res, true);

    const missing = await app.request("https://weather.apadgett.com/api/unknown-route");
    expect(missing.status).toBe(404);
    expect(missing.headers.get("Cache-Control")).toBe("no-store");
    expect(missing.headers.get("Content-Type")).toContain("application/json");
    expectBaselineSecurityHeaders(missing, true);
    expect(await missing.json()).toEqual({ error: "Not found" });

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const boom = await app.request("https://weather.apadgett.com/test-boom");
    expect(boom.status).toBe(500);
    expectBaselineSecurityHeaders(boom, true);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.parse(String(errorSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(logged).toMatchObject({
      level: "error",
      event: "api_unhandled_error",
      method: "GET",
      path: "/test-boom",
      message: "Simulated boom",
    });
  });

  it("maintains exact security header, CSP, and Cache-Control parity on HTTPS while allowing self-hosted HTTP LAN access", async () => {
    const headersPath = path.resolve(import.meta.dirname, "../..", "public/_headers");
    expect(fs.existsSync(headersPath)).toBe(true);
    const parsed = parseCloudflareHeadersFile(fs.readFileSync(headersPath, "utf8"));
    const rootHeaders = parsed.get("/*");
    expect(rootHeaders).toBeDefined();

    for (const [name, expected] of Object.entries(BASELINE_SECURITY_HEADERS)) {
      expect(rootHeaders?.get(name), `public/_headers /* ${name}`).toBe(expected);
    }
    expect(rootHeaders?.get("Content-Security-Policy")).toBe(HTML_CSP);
    expect(rootHeaders?.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
    expect(parsed.get("/assets/*")?.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable"
    );

    const app = createWeatherApiApp();
    app.get("/", (c) => c.html("<!doctype html><html></html>"));

    // HTTPS URL enforces HSTS and upgrade-insecure-requests
    const httpsRes = await app.request("https://weather.apadgett.com/");
    expect(httpsRes.status).toBe(200);
    expectBaselineSecurityHeaders(httpsRes, true);
    expect(httpsRes.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
    const httpsCsp = httpsRes.headers.get("Content-Security-Policy") ?? "";
    expect(httpsCsp).toBe(HTML_CSP);
    expect(httpsCsp).toContain("script-src 'self'");
    expect(httpsCsp).toContain("frame-ancestors 'none'");
    expect(httpsCsp).toContain("form-action 'self'");
    expect(httpsCsp).toContain("upgrade-insecure-requests");

    // Proxied HTTPS via x-forwarded-proto also enforces HSTS and upgrade-insecure-requests
    const proxiedRes = await app.request("http://127.0.0.1:3000/", {
      headers: { "x-forwarded-proto": "https" },
    });
    expect(proxiedRes.status).toBe(200);
    expectBaselineSecurityHeaders(proxiedRes, true);
    expect(proxiedRes.headers.get("Content-Security-Policy")).toBe(HTML_CSP);

    // Plain HTTP (self-hosted LAN Node 24) omits HSTS and upgrade-insecure-requests so assets/API load
    const httpRes = await app.request("http://localhost:3000/");
    expect(httpRes.status).toBe(200);
    expectBaselineSecurityHeaders(httpRes, false);
    expect(httpRes.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
    const httpCsp = httpRes.headers.get("Content-Security-Policy") ?? "";
    expect(httpCsp).toBe(HTML_CSP_HTTP);
    expect(httpCsp).toContain("script-src 'self'");
    expect(httpCsp).not.toContain("upgrade-insecure-requests");

    const radarSrc = [
      fs.readFileSync(
        path.resolve(import.meta.dirname, "../..", "src/components/RadarMapInner.tsx"),
        "utf8"
      ),
      fs.readFileSync(
        path.resolve(import.meta.dirname, "../..", "src/components/radar-map-overlays.ts"),
        "utf8"
      ),
    ].join("\n");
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
      if (u.includes("day1otlk_cat")) return json(spcGeo("SLGT", true));
      if (u.includes("nws_local_storm_reports") || u.includes("lsr.geojson")) {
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
