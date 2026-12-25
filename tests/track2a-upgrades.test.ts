import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getLocationPreviews } from "@/app/api/location/previews/route";
import { GET as resolveLocation } from "@/app/api/location/resolve/route";
import { GET as searchLocation } from "@/app/api/location/search/route";
import { GET as getLocationShowcase } from "@/app/api/location/showcase/route";
import { POST as postTelemetry } from "@/app/api/telemetry/route";
import { POST as postInterpret } from "@/app/api/weather/interpret/route";
import { isUsNwsBounds, MINNEAPOLIS_LOCATION } from "@/lib/config/locations";
import { convertTempFromF, formatTemp } from "@/lib/units-preference";
import { buildWeatherUrl } from "@/lib/url-state";
import { fetchOpenMeteoAirQuality } from "@/providers/open-meteo/air-quality";
import { clearAllServerCaches } from "@/services/application/server-cache";
import {
  buildCalmDayTake,
  formatClimateDepartureNote,
  latLonToSlippyTile,
  resolveSkyMood,
} from "@/services/domain/sky-mood";

describe("Track 2A upgrades: global fallback, Workers rate limits, AQI, showcase/previews, sky mood & clean URLs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearAllServerCaches();
  });

  it("recognizes US territories (Guam, American Samoa) and resolves global cities without calling NWS", async () => {
    expect(isUsNwsBounds(13.4443, 144.7937)).toBe(true); // Guam (GUM)
    expect(isUsNwsBounds(-14.2756, -170.702)).toBe(true); // American Samoa (PPG)
    expect(isUsNwsBounds(51.5074, -0.1278)).toBe(false); // London
    expect(isUsNwsBounds(35.6762, 139.6503)).toBe(false); // Tokyo

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const londonRes = await resolveLocation(
      new Request(
        "http://localhost/api/location/resolve?lat=51.5074&lon=-0.1278&name=London&state=United%20Kingdom&tz=Europe/London"
      )
    );
    expect(londonRes.status).toBe(200);
    expect(fetchSpy).not.toHaveBeenCalled();
    const londonBody = (await londonRes.json()) as {
      location: {
        name: string;
        state: string;
        timezone: string;
        nwsOffice: string;
        isUs?: boolean;
      };
    };
    expect(londonBody.location).toMatchObject({
      name: "London",
      state: "United Kingdom",
      timezone: "Europe/London",
      nwsOffice: "",
      isUs: false,
    });

    // Border city inside US bounding box (Toronto) gracefully falls back when NWS /points returns 404
    fetchSpy.mockResolvedValueOnce(new Response("Not Found", { status: 404 }));
    const torontoRes = await resolveLocation(
      new Request(
        "http://localhost/api/location/resolve?lat=43.6532&lon=-79.3832&name=Toronto&state=Canada&tz=America/Toronto"
      )
    );
    expect(torontoRes.status).toBe(200);
    const torontoBody = (await torontoRes.json()) as {
      location: { name: string; state: string; isUs?: boolean; nwsOffice: string };
    };
    expect(torontoBody.location).toMatchObject({
      name: "Toronto",
      state: "Canada",
      isUs: false,
      nwsOffice: "",
    });
  });

  it("supports international cities in /api/location/search and sanitizes upstream errors with no-store", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        results: [
          {
            id: 2643743,
            name: "London",
            latitude: 51.5085,
            longitude: -0.1257,
            admin1: "England",
            country: "United Kingdom",
            country_code: "GB",
            timezone: "Europe/London",
          },
        ],
      })
    );

    const res = await searchLocation(new Request("http://localhost/api/location/search?q=London"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      results: { name: string; state: string; countryCode?: string; timezone: string }[];
    };
    expect(body.results[0]).toMatchObject({
      name: "London",
      state: "United Kingdom",
      countryCode: "GB",
      timezone: "Europe/London",
    });

    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("internal upstream secret detail"));
    const failRes = await searchLocation(
      new Request("http://localhost/api/location/search?q=Tokyo")
    );
    expect(failRes.status).toBe(502);
    expect(failRes.headers.get("Cache-Control")).toBe("no-store");
    const failBody = (await failRes.json()) as { error: string };
    expect(failBody.error).not.toContain("secret detail");
  });

  it("ranks Active US Weather showcase cities and batches live saved-city previews in 1 Open-Meteo call", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = new URL(String(input));
      const count = url.searchParams.get("latitude")?.split(",").length ?? 1;
      return Response.json(
        Array.from({ length: count }, (_, idx) => ({
          current: {
            temperature_2m: idx === 0 ? -4 : 18,
            weather_code: idx === 0 ? 75 : idx === 3 ? 95 : 0,
            is_day: 1,
            wind_gusts_10m: idx === 0 ? 45 : 14,
          },
          daily: {
            temperature_2m_max: [idx === 0 ? -1 : 22],
            temperature_2m_min: [idx === 0 ? -8 : 11],
            precipitation_sum: [idx === 0 ? 15 : 0],
            snowfall_sum: [idx === 0 ? 12.7 : 0],
          },
        }))
      );
    });

    const showcaseRes = await getLocationShowcase(
      new Request("http://localhost/api/location/showcase")
    );
    expect(showcaseRes.status).toBe(200);
    const showcase = (await showcaseRes.json()) as {
      cities: { location: { name: string }; preview: { highlight: string | null } }[];
    };
    expect(showcase.cities).toHaveLength(4);
    expect(showcase.cities[0]?.preview.highlight).toBe("Thunderstorms");
    expect(showcase.cities[1]?.preview.highlight).toContain("snow");

    const previewRes = await getLocationPreviews(
      new Request(
        "http://localhost/api/location/previews?coords=minneapolis-mn:44.9778,-93.2650|denver-co:39.7392,-104.9903"
      )
    );
    expect(previewRes.status).toBe(200);
    const previewBody = (await previewRes.json()) as {
      previews: { id: string; tempF: number | null }[];
    };
    expect(previewBody.previews).toHaveLength(2);
    expect(previewBody.previews[0]?.id).toBe("minneapolis-mn");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("enforces Cloudflare Workers AI_RATE_LIMITER and TELEMETRY_RATE_LIMITER bindings cleanly", async () => {
    const denyLimiter = { limit: vi.fn().mockResolvedValue({ success: false }) };

    const aiBlocked = await postInterpret(
      new Request("https://weather.apadgett.com/api/weather/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "198.51.100.7" },
        body: JSON.stringify({
          mode: "qa",
          lat: 44.9778,
          lon: -93.265,
          question: "Will it snow tonight?",
        }),
      }),
      { GEMINI_API_KEY: "test-key", AI_RATE_LIMITER: denyLimiter }
    );
    expect(aiBlocked.status).toBe(429);
    expect(aiBlocked.headers.get("Retry-After")).toBe("60");
    expect(denyLimiter.limit).toHaveBeenCalledWith({ key: "ai:198.51.100.7" });

    const telBlocked = await postTelemetry(
      new Request("https://weather.apadgett.com/api/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": "198.51.100.7" },
        body: JSON.stringify({
          type: "vital",
          name: "LCP",
          value: 1400,
          rating: "good",
          path: "/",
        }),
      }),
      { TELEMETRY_RATE_LIMITER: denyLimiter }
    );
    expect(telBlocked.status).toBe(429);
    expect(denyLimiter.limit).toHaveBeenCalledWith({ key: "telemetry:198.51.100.7" });
  });

  it("fetches and classifies Air Quality cleanly and degrades to null on outage", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        current: { us_aqi: 42, pm2_5: 8.4, ozone: 36 },
      })
    );
    const ok = await fetchOpenMeteoAirQuality(44.9778, -93.265, "America/Chicago");
    expect(ok).toEqual({
      usAqi: 42,
      category: "Good",
      tone: "sage",
      pm25: 8.4,
      ozone: 36,
    });

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("timeout"));
    expect(await fetchOpenMeteoAirQuality(44.9778, -93.265, "America/Chicago")).toBeNull();
  });

  it("resolves weather & solar-phase sky moods, calm-day takes, unit conversions, Slippy tiles, and clean default URLs", () => {
    // Golden hour near sunset (4:30 PM CST = 22:30Z)
    expect(
      resolveSkyMood({
        weatherCode: 0,
        isDay: true,
        sunrise: "2026-12-20T07:48",
        sunset: "2026-12-20T16:33",
        timezone: "America/Chicago",
        now: new Date("2026-12-20T22:15:00Z"),
      })
    ).toBe("golden-hour");

    expect(
      resolveSkyMood({
        weatherCode: 75,
        isDay: true,
        timezone: "America/Chicago",
        now: new Date("2026-12-20T18:00:00Z"),
      })
    ).toBe("snow");

    expect(formatClimateDepartureNote(9, "F")).toBe("9° warmer than average");
    expect(formatClimateDepartureNote(-9, "C")).toBe("5° cooler than average");
    expect(formatClimateDepartureNote(1, "F")).toBe("Right around seasonal average");

    const take = buildCalmDayTake({
      conditionLabel: "Mostly Sunny",
      windMph: 8,
      gustMph: null,
      dewpointLabel: "Crisp",
      departureF: 8,
      unit: "F",
    });
    expect(take).toContain("Mostly Sunny");
    expect(take).toContain("8° warmer than average");

    expect(convertTempFromF(32, "C")).toBe(0);
    expect(formatTemp(32, "C")).toBe("0°");
    expect(formatTemp(68, "C", true)).toBe("20°C");

    const tile = latLonToSlippyTile(44.9778, -93.265, 6);
    expect(tile.x).toBe(15);
    expect(tile.y).toBe(23);
    expect(tile.fracX).toBeGreaterThanOrEqual(0);
    expect(tile.fracX).toBeLessThan(1);

    // Clean default root URL for Minneapolis Today; tab-only query for secondary Minneapolis tabs
    expect(buildWeatherUrl("/", MINNEAPOLIS_LOCATION, "today")).toBe("/");
    expect(buildWeatherUrl("/", MINNEAPOLIS_LOCATION, "radar")).toBe("/?tab=radar");
    expect(buildWeatherUrl("/", { id: "denver-co", lat: 39.7392, lon: -104.9903 }, "models")).toBe(
      "/?lat=39.7392&lon=-104.9903&tab=models"
    );
  });
});
