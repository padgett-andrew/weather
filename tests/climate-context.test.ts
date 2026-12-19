import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/weather/climate/route";
import { MINNEAPOLIS_LOCATION } from "@/lib/config/locations";
import type { ClimateApiResponse } from "@/lib/types/dashboard";
import { fetchDailyClimateForLocation, resolveAcisRecordEndDate } from "@/providers/acis/client";
import { buildMeteorologicalSnapshot } from "@/services/domain/ai-context";
import {
  compareWithClimatology,
  extractDailyRecords,
  parseAcisNumber,
} from "@/services/domain/climate-context";

describe("daily climatology & record detection", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses ACIS numeric strings while preserving 0 and treating M/T as null", () => {
    expect(parseAcisNumber("0")).toBe(0);
    expect(parseAcisNumber("68.4")).toBe(68.4);
    expect(parseAcisNumber("M")).toBeNull();
    expect(parseAcisNumber("T")).toBeNull();
    expect(parseAcisNumber("")).toBeNull();
  });

  it("extracts record high and low with most recent year on ties", () => {
    const records = extractDailyRecords([
      ["1872-11-20", "32", "18"],
      ["1939-11-20", "69", "41"],
      ["1988-11-20", "M", "-8"],
      ["2001-11-20", "69", "44"],
    ]);

    expect(records.recordHighF).toBe(69);
    expect(records.recordHighYear).toBe(2001);
    expect(records.recordLowF).toBe(-8);
    expect(records.recordLowYear).toBe(1988);
    expect(records.periodStartYear).toBe(1872);
  });

  it("flags near, tied, and broken daily record highs with departure from normal", () => {
    const base = {
      stationId: "MSPthr",
      stationName: "Minneapolis-St. Paul",
      dateLabel: "Nov 20",
      isoDate: "2026-11-20",
      normalHighF: 39,
      normalLowF: 24,
      recordHighF: 68,
      recordHighYear: 1939,
      recordLowF: -7,
      recordLowYear: 1937,
      periodStartYear: 1872,
    };

    const near = compareWithClimatology(base, 66, 42);
    expect(near.recordHighStatus).toBe("near");
    expect(near.highDepartureF).toBe(27);
    expect(near.headline).toContain("threatens the Nov 20 record high of 68°F (1939)");

    const broken = compareWithClimatology(base, 70, 45);
    expect(broken.recordHighStatus).toBe("broken");
    expect(broken.headline).toContain("exceeds");

    const normal = compareWithClimatology(base, 40, 25);
    expect(normal.recordHighStatus).toBe("none");
    expect(normal.headline).toBeNull();
  });

  it("serves /api/weather/climate from mocked ACIS responses with 6h cache", async () => {
    let callCount = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            meta: { name: "MINNEAPOLIS ST PAUL AREA" },
            data: [["2026-11-20", "39.0", "24.5"]],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            ["1939-11-20", "68", "40"],
            ["1937-11-20", "12", "-7"],
          ],
        }),
        { status: 200 }
      );
    });

    const res = await GET(new Request("http://localhost/api/weather/climate"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=21600");

    const body = (await res.json()) as {
      climate: {
        normalHighF: number | null;
        recordHighF: number | null;
        recordHighYear: number | null;
      };
      degradedSources: string[];
    };
    expect(body.climate.normalHighF).toBe(39);
    expect(body.climate.recordHighF).toBe(68);
    expect(body.climate.recordHighYear).toBe(1939);
    expect(body.degradedSources).toHaveLength(0);
  });

  it("avoids Minneapolis MSPthr fallback for non-Minneapolis coordinates while preserving Minneapolis MSPthr", async () => {
    const iso = "2026-12-17T12:00:00Z";
    const emptySpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ meta: [] }));
    const miamiEmpty = await fetchDailyClimateForLocation({
      lat: 25.7617,
      lon: -80.1918,
      timezone: "America/New_York",
      now: new Date(iso),
    });
    expect(miamiEmpty.climate.stationId).toBe("");
    expect(miamiEmpty.climate.stationId).not.toBe("MSPthr");
    expect([miamiEmpty.climate.normalHighF, miamiEmpty.climate.recordHighF]).toEqual([null, null]);
    expect(miamiEmpty.degradedSources).toContain("ACIS Climate Station (unavailable)");
    expect(emptySpy).toHaveBeenCalledTimes(1);

    const miamiSnap = buildMeteorologicalSnapshot({
      location: {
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
      },
      observations: null,
      ensemble: null,
      models: null,
      afd: null,
      convective: null,
      climate: miamiEmpty,
      degradedSources: miamiEmpty.degradedSources,
    });
    expect(miamiSnap).not.toContain("[DAILY CLIMATOLOGY & RECORDS");
    expect(miamiSnap).not.toContain("MSPthr");
    expect(miamiSnap).toContain("ACIS Climate Station (unavailable)");

    vi.restoreAllMocks();
    const errSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("Down", { status: 503 }));
    const miami503 = await fetchDailyClimateForLocation({
      lat: 25.7617,
      lon: -80.1918,
      timezone: "America/New_York",
      now: new Date(iso),
    });
    expect([
      miami503.climate.stationId,
      miami503.climate.normalHighF,
      miami503.climate.recordHighF,
    ]).toEqual(["", null, null]);
    expect(miami503.degradedSources.length).toBeGreaterThan(0);
    expect(errSpy).toHaveBeenCalledTimes(1);

    const routeRes = await GET(
      new Request(
        "http://localhost/api/weather/climate?lat=25.7617&lon=-80.1918&tz=America/New_York"
      )
    );
    const routeBody = (await routeRes.json()) as ClimateApiResponse;
    expect(routeBody.climate.stationId).toBe("");
    expect(routeBody.degradedSources.length).toBeGreaterThan(0);

    vi.restoreAllMocks();
    let call = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      call += 1;
      if (call === 1) {
        return Response.json({
          meta: { name: "MINNEAPOLIS ST PAUL AREA" },
          data: [["2026-12-17", "26.0", "11.0"]],
        });
      }
      return Response.json({ data: [["1939-12-17", "55", "30"]] });
    });
    const mpls = await fetchDailyClimateForLocation({
      lat: MINNEAPOLIS_LOCATION.lat,
      lon: MINNEAPOLIS_LOCATION.lon,
      timezone: MINNEAPOLIS_LOCATION.timezone,
      now: new Date(iso),
    });
    expect([mpls.climate.stationId, mpls.climate.normalHighF, mpls.degradedSources.length]).toEqual(
      ["MSPthr", 26, 0]
    );
  });

  it("handles Feb 29 leap-day record edate, distance-sorts ACIS ThreadEx stations, and rejects invalid ?station=", async () => {
    expect(resolveAcisRecordEndDate(2028, "02-29")).toBe("2024-02-29");
    expect(resolveAcisRecordEndDate(1904, "02-29")).toBe("1896-02-29");
    expect(resolveAcisRecordEndDate(2026, "11-20")).toBe("2025-11-20");

    const badStationRes = await GET(
      new Request("http://localhost/api/weather/climate?station=INVALID_ID")
    );
    expect(badStationRes.status).toBe(400);

    // Distance sorting: farther station listed first in bbox, closer ThreadEx listed second
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("StnMeta")) {
        return Response.json({
          meta: [
            { name: "Far Station", sids: ["FARthr 9"], ll: [-105.4, 40.2] },
            { name: "Denver Area", sids: ["DENthr 9"], ll: [-104.98, 39.74] },
          ],
        });
      }
      return Response.json({
        meta: { name: "Denver Area" },
        data: [["2026-12-17", "44.0", "18.0"]],
      });
    });

    const denverClimate = await fetchDailyClimateForLocation({
      lat: 39.7392,
      lon: -104.9903,
      timezone: "America/Denver",
      now: new Date("2026-12-17T18:00:00Z"),
    });
    expect(denverClimate.climate.stationId).toBe("DENthr");
  });
});
