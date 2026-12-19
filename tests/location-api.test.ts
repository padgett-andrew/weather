import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as resolveLocation } from "@/app/api/location/resolve/route";
import { GET as searchLocation } from "@/app/api/location/search/route";
import { GET as getAfd } from "@/app/api/weather/afd/route";
import { parseCityStateQuery } from "@/providers/open-meteo/geocoding";

describe("dynamic location search, resolve, and office routing", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects short search queries with 400 and returns US cities from geocoder", async () => {
    const shortRes = await searchLocation(new Request("http://localhost/api/location/search?q=a"));
    expect(shortRes.status).toBe(400);

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              id: 4887398,
              name: "Chicago",
              latitude: 41.85,
              longitude: -87.65,
              admin1: "Illinois",
              admin2: "Cook",
              country_code: "US",
              timezone: "America/Chicago",
            },
          ],
        }),
        { status: 200 }
      )
    );

    const res = await searchLocation(new Request("http://localhost/api/location/search?q=Chicago"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { name: string; state: string }[] };
    expect(body.results[0]?.name).toBe("Chicago");
    expect(body.results[0]?.state).toBe("Illinois");
  });

  it("parses City, ST and City State queries and filters geocoder matches to the requested state", async () => {
    expect(parseCityStateQuery("Portland, ME")).toEqual({
      cityQuery: "Portland",
      stateFilter: "Maine",
    });
    expect(parseCityStateQuery("Austin TX")).toEqual({
      cityQuery: "Austin",
      stateFilter: "Texas",
    });
    expect(parseCityStateQuery("Minneapolis, Minnesota")).toEqual({
      cityQuery: "Minneapolis",
      stateFilter: "Minnesota",
    });
    expect(parseCityStateQuery("New York")).toEqual({
      cityQuery: "New York",
      stateFilter: null,
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        results: [
          {
            id: 1,
            name: "Portland",
            latitude: 45.5234,
            longitude: -122.6762,
            admin1: "Oregon",
            admin2: "Multnomah",
            country_code: "US",
            timezone: "America/Los_Angeles",
          },
          {
            id: 2,
            name: "Portland",
            latitude: 43.6591,
            longitude: -70.2568,
            admin1: "Maine",
            admin2: "Cumberland",
            country_code: "US",
            timezone: "America/New_York",
          },
        ],
      })
    );

    const res = await searchLocation(
      new Request("http://localhost/api/location/search?q=Portland%2C%20ME")
    );
    expect(res.status).toBe(200);
    const calledUrl = String(fetchSpy.mock.calls[0]?.[0]);
    expect(calledUrl).toContain("name=Portland");
    expect(calledUrl).not.toContain("ME");

    const body = (await res.json()) as { results: { name: string; state: string }[] };
    expect(body.results).toHaveLength(1);
    expect(body.results[0]).toMatchObject({ name: "Portland", state: "Maine" });
    expect(calledUrl).toContain("count=50");
  });

  it("handles Washington D.C. aliases, Puerto Rico countryCode=PR, and space-separated full state names", async () => {
    expect(parseCityStateQuery("Washington, D.C.")).toEqual({
      cityQuery: "Washington",
      stateFilter: "District of Columbia",
    });
    expect(parseCityStateQuery("Washington DC")).toEqual({
      cityQuery: "Washington",
      stateFilter: "District of Columbia",
    });
    expect(parseCityStateQuery("Washington D.C.")).toEqual({
      cityQuery: "Washington",
      stateFilter: "District of Columbia",
    });
    expect(parseCityStateQuery("Portland Maine")).toEqual({
      cityQuery: "Portland",
      stateFilter: "Maine",
    });
    expect(parseCityStateQuery("Charleston West Virginia")).toEqual({
      cityQuery: "Charleston",
      stateFilter: "West Virginia",
    });
    expect(parseCityStateQuery("San Juan, PR")).toEqual({
      cityQuery: "San Juan",
      stateFilter: "Puerto Rico",
    });
    expect(parseCityStateQuery("San Juan Puerto Rico")).toEqual({
      cityQuery: "San Juan",
      stateFilter: "Puerto Rico",
    });

    const dcFetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        results: [
          {
            id: 4140963,
            name: "Washington",
            latitude: 38.8951,
            longitude: -77.0364,
            admin1: "Washington, D.C.",
            country_code: "US",
            timezone: "America/New_York",
          },
          {
            id: 5815135,
            name: "Washington",
            latitude: 47.7511,
            longitude: -120.7401,
            admin1: "Washington",
            country_code: "US",
            timezone: "America/Los_Angeles",
          },
        ],
      })
    );

    const dcRes = await searchLocation(
      new Request("http://localhost/api/location/search?q=Washington%2C%20D.C.")
    );
    expect(dcRes.status).toBe(200);
    expect(String(dcFetchSpy.mock.calls[0]?.[0])).toContain("count=50");
    const dcBody = (await dcRes.json()) as { results: { name: string; state: string }[] };
    expect(dcBody.results).toHaveLength(1);
    expect(dcBody.results[0]).toMatchObject({ name: "Washington", state: "Washington, D.C." });

    const prFetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        results: [
          {
            id: 4568127,
            name: "San Juan",
            latitude: 18.4663,
            longitude: -66.1057,
            admin1: "San Juan",
            country_code: "PR",
            timezone: "America/Puerto_Rico",
          },
        ],
      })
    );

    const prRes = await searchLocation(
      new Request("http://localhost/api/location/search?q=San%20Juan%2C%20PR")
    );
    expect(prRes.status).toBe(200);
    const prUrl = String(prFetchSpy.mock.calls.at(-1)?.[0]);
    expect(prUrl).toContain("countryCode=PR");
    expect(prUrl).not.toContain("countryCode=US");
    expect(prUrl).toContain("count=50");
    const prBody = (await prRes.json()) as { results: { name: string; state: string }[] };
    expect(prBody.results).toHaveLength(1);
    expect(prBody.results[0]).toMatchObject({ name: "San Juan", state: "Puerto Rico" });
  });

  it("resolves arbitrary US coordinates via NWS /points and nearest stations", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/points/")) {
        return new Response(
          JSON.stringify({
            properties: {
              cwa: "BOU",
              gridX: 62,
              gridY: 60,
              radarStation: "KFTG",
              timeZone: "America/Denver",
              observationStations: "https://api.weather.gov/gridpoints/BOU/62,60/stations",
              relativeLocation: {
                properties: { city: "Denver", state: "CO" },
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
              geometry: { coordinates: [-104.67, 39.86] },
              properties: { stationIdentifier: "KDEN", name: "Denver Intl" },
            },
            {
              geometry: { coordinates: [-104.85, 39.57] },
              properties: { stationIdentifier: "KAPA", name: "Centennial Airport" },
            },
          ],
        }),
        { status: 200 }
      );
    });

    const res = await resolveLocation(
      new Request("http://localhost/api/location/resolve?lat=39.7392&lon=-104.9903")
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      location: { name: string; nwsOffice: string; nexradSite: string; stations: { id: string }[] };
    };
    expect(body.location.name).toBe("Denver");
    expect(body.location.nwsOffice).toBe("BOU");
    expect(body.location.nexradSite).toBe("KFTG");
    expect(body.location.stations.map((s) => s.id)).toEqual(["KDEN", "KAPA"]);
  });

  it("enforces official NWS office allowlist on /api/weather/afd", async () => {
    const badPath = await getAfd(new Request("http://localhost/api/weather/afd?office=../../etc"));
    expect(badPath.status).toBe(400);

    const unknownOffice = await getAfd(new Request("http://localhost/api/weather/afd?office=ZZZ"));
    expect(unknownOffice.status).toBe(400);
  });
});
