import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as resolveLocation } from "@/app/api/location/resolve/route";
import { GET as searchLocation } from "@/app/api/location/search/route";
import { GET as getAfd } from "@/app/api/weather/afd/route";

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
