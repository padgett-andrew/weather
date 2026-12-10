import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as resolveLocation } from "@/app/api/location/resolve/route";
import { GET as getClimate } from "@/app/api/weather/climate/route";
import { GET as getObservations } from "@/app/api/weather/observations/route";
import { clearAllServerCaches } from "@/services/server-cache";

async function withProductionCaching<T>(fn: () => Promise<T>): Promise<T> {
  const env = process.env as Record<string, string | undefined>;
  const prevNodeEnv = env.NODE_ENV;
  const prevVitest = env.VITEST;
  env.NODE_ENV = "production";
  delete env.VITEST;
  try {
    return await fn();
  } finally {
    if (prevNodeEnv === undefined) {
      delete env.NODE_ENV;
    } else {
      env.NODE_ENV = prevNodeEnv;
    }
    if (prevVitest === undefined) {
      delete env.VITEST;
    } else {
      env.VITEST = prevVitest;
    }
  }
}

describe("production-mode route caching regressions (offline)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    clearAllServerCaches();
  });

  it("does not cache partial-failure empty stations on /api/location/resolve", async () => {
    await withProductionCaching(async () => {
      let stationsHealthy = false;
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("/points/")) {
          return new Response(
            JSON.stringify({
              properties: {
                cwa: "LOT",
                gridX: 76,
                gridY: 73,
                radarStation: "KLOT",
                timeZone: "America/Chicago",
                observationStations:
                  "https://api.weather.gov/gridpoints/LOT/76,73/stations",
                relativeLocation: {
                  properties: { city: "Chicago", state: "IL" },
                },
              },
            }),
            { status: 200 }
          );
        }
        if (!stationsHealthy) {
          return new Response("Service Unavailable", { status: 503 });
        }
        return new Response(
          JSON.stringify({
            features: [
              {
                geometry: { coordinates: [-87.9, 41.98] },
                properties: {
                  stationIdentifier: "KORD",
                  name: "Chicago O'Hare Intl",
                },
              },
            ],
          }),
          { status: 200 }
        );
      });

      const url =
        "http://localhost/api/location/resolve?lat=41.8781&lon=-87.6298&name=Chicago&state=IL";

      const degradedRes = await resolveLocation(new Request(url));
      expect(degradedRes.status).toBe(200);
      expect(degradedRes.headers.get("X-Cache")).toBe("MISS");
      const degradedBody = (await degradedRes.json()) as {
        location: { stations: { id: string }[] };
      };
      expect(degradedBody.location.stations).toHaveLength(0);

      // Once NWS /stations recovers, the next call must be a MISS and populate stations
      stationsHealthy = true;
      const recoveredRes = await resolveLocation(new Request(url));
      expect(recoveredRes.status).toBe(200);
      expect(recoveredRes.headers.get("X-Cache")).toBe("MISS");
      const recoveredBody = (await recoveredRes.json()) as {
        location: { stations: { id: string }[] };
      };
      expect(recoveredBody.location.stations.map((s) => s.id)).toEqual(["KORD"]);

      // Subsequent call with populated stations must now serve HIT
      const cachedRes = await resolveLocation(new Request(url));
      expect(cachedRes.status).toBe(200);
      expect(cachedRes.headers.get("X-Cache")).toBe("HIT");
    });
  });

  it("prevents name/state delimiter collisions in /api/location/resolve cache keys", async () => {
    await withProductionCaching(async () => {
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("/points/")) {
          return new Response(
            JSON.stringify({
              properties: {
                cwa: "LOT",
                gridX: 76,
                gridY: 73,
                radarStation: "KLOT",
                timeZone: "America/Chicago",
                observationStations:
                  "https://api.weather.gov/gridpoints/LOT/76,73/stations",
                relativeLocation: {
                  properties: { city: "Chicago", state: "IL" },
                },
              },
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            features: [
              {
                geometry: { coordinates: [-87.9, 41.98] },
                properties: {
                  stationIdentifier: "KORD",
                  name: "Chicago O'Hare Intl",
                },
              },
            ],
          }),
          { status: 200 }
        );
      });

      const firstRes = await resolveLocation(
        new Request(
          "http://localhost/api/location/resolve?lat=41.8781&lon=-87.6298&name=Chicago:North&state=IL"
        )
      );
      expect(firstRes.status).toBe(200);
      expect(firstRes.headers.get("X-Cache")).toBe("MISS");
      const firstBody = (await firstRes.json()) as {
        location: { name: string; state: string };
      };
      expect(firstBody.location.name).toBe("Chicago:North");
      expect(firstBody.location.state).toBe("IL");

      const secondRes = await resolveLocation(
        new Request(
          "http://localhost/api/location/resolve?lat=41.8781&lon=-87.6298&name=Chicago&state=North:IL"
        )
      );
      expect(secondRes.status).toBe(200);
      expect(secondRes.headers.get("X-Cache")).toBe("MISS");
      const secondBody = (await secondRes.json()) as {
        location: { name: string; state: string };
      };
      expect(secondBody.location.name).toBe("Chicago");
      expect(secondBody.location.state).toBe("North:IL");
    });
  });

  it("handles supplementary-plane Unicode characters at truncation boundaries on /api/location/resolve without URIError", async () => {
    await withProductionCaching(async () => {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (input) => {
          const url = String(input);
          if (url.includes("/points/")) {
            return new Response(
              JSON.stringify({
                properties: {
                  cwa: "LOT",
                  gridX: 76,
                  gridY: 73,
                  radarStation: "KLOT",
                  timeZone: "America/Chicago",
                  observationStations:
                    "https://api.weather.gov/gridpoints/LOT/76,73/stations",
                  relativeLocation: {
                    properties: { city: "Chicago", state: "IL" },
                  },
                },
              }),
              { status: 200 }
            );
          }
          return new Response(
            JSON.stringify({
              features: [
                {
                  geometry: { coordinates: [-87.9, 41.98] },
                  properties: {
                    stationIdentifier: "KORD",
                    name: "Chicago O'Hare Intl",
                  },
                },
              ],
            }),
            { status: 200 }
          );
        });

      const boundaryName = "A".repeat(59) + "🌧";
      const nameUrl = `http://localhost/api/location/resolve?lat=41.8781&lon=-87.6298&name=${encodeURIComponent(boundaryName)}&state=IL`;

      const nameMiss = await resolveLocation(new Request(nameUrl));
      expect(nameMiss.status).toBe(200);
      expect(nameMiss.headers.get("X-Cache")).toBe("MISS");
      const nameMissBody = (await nameMiss.json()) as {
        location: { name: string; state: string };
      };
      expect(nameMissBody.location.name).toBe(boundaryName);
      expect(Array.from(nameMissBody.location.name)).toHaveLength(60);
      expect(nameMissBody.location.state).toBe("IL");
      const fetchesAfterNameMiss = fetchSpy.mock.calls.length;

      const nameHit = await resolveLocation(new Request(nameUrl));
      expect(nameHit.status).toBe(200);
      expect(nameHit.headers.get("X-Cache")).toBe("HIT");
      expect(fetchSpy.mock.calls.length).toBe(fetchesAfterNameMiss);
      const nameHitBody = (await nameHit.json()) as {
        location: { name: string; state: string };
      };
      expect(nameHitBody.location.name).toBe(boundaryName);

      // Over-limit (>60 code points) truncates cleanly to the same 60-code-point key
      const overLimitNameUrl = `http://localhost/api/location/resolve?lat=41.8781&lon=-87.6298&name=${encodeURIComponent(boundaryName + "EXTRA")}&state=IL`;
      const overLimitHit = await resolveLocation(new Request(overLimitNameUrl));
      expect(overLimitHit.status).toBe(200);
      expect(overLimitHit.headers.get("X-Cache")).toBe("HIT");
      expect(fetchSpy.mock.calls.length).toBe(fetchesAfterNameMiss);

      const boundaryState = "B".repeat(39) + "🌧";
      const stateUrl = `http://localhost/api/location/resolve?lat=41.8781&lon=-87.6298&name=Chicago&state=${encodeURIComponent(boundaryState)}`;

      const stateMiss = await resolveLocation(new Request(stateUrl));
      expect(stateMiss.status).toBe(200);
      expect(stateMiss.headers.get("X-Cache")).toBe("MISS");
      const stateMissBody = (await stateMiss.json()) as {
        location: { name: string; state: string };
      };
      expect(stateMissBody.location.name).toBe("Chicago");
      expect(stateMissBody.location.state).toBe(boundaryState);
      expect(Array.from(stateMissBody.location.state)).toHaveLength(40);
      const fetchesAfterStateMiss = fetchSpy.mock.calls.length;

      const stateHit = await resolveLocation(new Request(stateUrl));
      expect(stateHit.status).toBe(200);
      expect(stateHit.headers.get("X-Cache")).toBe("HIT");
      expect(fetchSpy.mock.calls.length).toBe(fetchesAfterStateMiss);
      const stateHitBody = (await stateHit.json()) as {
        location: { name: string; state: string };
      };
      expect(stateHitBody.location.state).toBe(boundaryState);
    });
  });

  it("isolates explicit ?stations=... from default curated stations on /api/weather/observations", async () => {
    await withProductionCaching(async () => {
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("/alerts/active")) {
          return new Response(JSON.stringify({ features: [] }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            properties: {
              timestamp: "2026-12-08T18:53:00Z",
              textDescription: "Clear",
              temperature: { value: -5.0 },
              dewpoint: { value: -10.0 },
              windSpeed: { value: 12.0, unitCode: "wmoUnit:km_h-1" },
              windGust: { value: null },
              windDirection: { value: 300 },
              seaLevelPressure: { value: 102000 },
              visibility: { value: 16093 },
            },
          }),
          { status: 200 }
        );
      });

      const customRes = await getObservations(
        new Request(
          "http://localhost/api/weather/observations?stations=KMSP,KMIC,KSTP,KFCM"
        )
      );
      expect(customRes.status).toBe(200);
      expect(customRes.headers.get("X-Cache")).toBe("MISS");
      const customBody = (await customRes.json()) as {
        observations: { stationId: string; stationName: string }[];
        degradedSources: string[];
      };
      expect(customBody.degradedSources).toHaveLength(0);
      expect(customBody.observations[0].stationName).toBe("KMSP");

      // Default call must not collide with the custom-stations cache entry
      const defaultRes = await getObservations(
        new Request("http://localhost/api/weather/observations")
      );
      expect(defaultRes.status).toBe(200);
      expect(defaultRes.headers.get("X-Cache")).toBe("MISS");
      const defaultBody = (await defaultRes.json()) as {
        observations: { stationId: string; stationName: string }[];
      };
      expect(defaultBody.observations[0].stationName).toBe(
        "Minneapolis–St. Paul Intl"
      );

      // Repeating default call hits the default curated cache entry
      const defaultHitRes = await getObservations(
        new Request("http://localhost/api/weather/observations")
      );
      expect(defaultHitRes.status).toBe(200);
      expect(defaultHitRes.headers.get("X-Cache")).toBe("HIT");
      const defaultHitBody = (await defaultHitRes.json()) as {
        observations: { stationId: string; stationName: string }[];
      };
      expect(defaultHitBody.observations[0].stationName).toBe(
        "Minneapolis–St. Paul Intl"
      );
    });
  });

  it("rolls over /api/weather/climate cache key across local midnight in location timezone", async () => {
    await withProductionCaching(async () => {
      vi.useFakeTimers();
      // 2026-12-07 23:55 CST (America/Chicago, UTC-6)
      vi.setSystemTime(new Date("2026-12-08T05:55:00Z"));

      vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          date?: string;
        };
        if (body.date) {
          const isDec8 = body.date.endsWith("-12-08");
          return new Response(
            JSON.stringify({
              meta: { name: "MINNEAPOLIS ST PAUL AREA" },
              data: [[body.date, isDec8 ? "28.0" : "29.0", isDec8 ? "13.0" : "14.0"]],
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            data: [
              ["1939-12-07", "59", "38"],
              ["1937-12-07", "10", "-12"],
            ],
          }),
          { status: 200 }
        );
      });

      const url = "http://localhost/api/weather/climate?tz=America/Chicago";

      const beforeMidnight = await getClimate(new Request(url));
      expect(beforeMidnight.status).toBe(200);
      expect(beforeMidnight.headers.get("X-Cache")).toBe("MISS");
      const dec7Body = (await beforeMidnight.json()) as {
        climate: { isoDate: string; normalHighF: number | null };
        degradedSources: string[];
      };
      expect(dec7Body.degradedSources).toHaveLength(0);
      expect(dec7Body.climate.isoDate).toBe("2026-12-07");
      expect(dec7Body.climate.normalHighF).toBe(29);

      // Still Dec 7 local time (23:58 CST) -> HIT
      vi.setSystemTime(new Date("2026-12-08T05:58:00Z"));
      const stillDec7 = await getClimate(new Request(url));
      expect(stillDec7.status).toBe(200);
      expect(stillDec7.headers.get("X-Cache")).toBe("HIT");

      // Cross local midnight into 2026-12-08 00:05 CST -> fresh MISS for new date
      vi.setSystemTime(new Date("2026-12-08T06:05:00Z"));
      const afterMidnight = await getClimate(new Request(url));
      expect(afterMidnight.status).toBe(200);
      expect(afterMidnight.headers.get("X-Cache")).toBe("MISS");
      const dec8Body = (await afterMidnight.json()) as {
        climate: { isoDate: string; normalHighF: number | null };
      };
      expect(dec8Body.climate.isoDate).toBe("2026-12-08");
      expect(dec8Body.climate.normalHighF).toBe(28);
    });
  });
});
