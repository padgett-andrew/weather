import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getConvective } from "@/app/api/weather/convective/route";
import { fetchIemConvectiveContext } from "@/providers/iem/client";
import { clearAllServerCaches } from "@/services/application/server-cache";
import {
  buildRadarLoopFrames,
  computeFramesToMount,
  formatLsrLocation,
  formatLsrMagnitude,
  formatLsrType,
  formatRadarWmsTime,
  formatSpcCategory,
  hasSpcOutlookPolygons,
  haversineMiles,
} from "@/services/domain/convective-format";
import { deriveSpcDay1FromGeoJson } from "@/services/domain/spc-outlook";

const MPLS_BOX = [
  [-94.5, 44.2],
  [-92.0, 44.2],
  [-92.0, 45.8],
  [-94.5, 45.8],
  [-94.5, 44.2],
];

describe("NOAA/NWS convective outlook, Local Storm Reports & radar loop feeds", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("computes accurate haversine distances in miles", () => {
    const mplsToStPaul = haversineMiles(44.9778, -93.265, 44.9537, -93.09);
    expect(mplsToStPaul).toBeGreaterThan(7);
    expect(mplsToStPaul).toBeLessThan(12);

    const mplsToEauClaire = haversineMiles(44.9778, -93.265, 44.8113, -91.4985);
    expect(mplsToEauClaire).toBeGreaterThan(80);
    expect(mplsToEauClaire).toBeLessThan(95);

    const mplsToChampaign = haversineMiles(44.9778, -93.265, 40.31, -88.15);
    expect(mplsToChampaign).toBeGreaterThan(380);
  });

  it("filters official NOAA NWS Local Storm Reports to <= 100 mi, normalizes fields, and sorts newest first", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("day1otlk_cat.nolyr.geojson")) {
        return Response.json({ type: "FeatureCollection", features: [] });
      }
      if (url.includes("nws_local_storm_reports")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [-88.15, 40.31] },
              properties: {
                descript: "Snow",
                magnitude: "3.0",
                units: "inch",
                loc_desc: "1 NE Rantoul",
                state: "IL",
                lsr_validtime: Date.parse("2026-12-15T12:00:00Z"),
                remarks: " ",
              },
            },
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [-93.09, 44.9537] },
              properties: {
                descript: "Snow",
                magnitude: "2.5",
                units: "inch",
                loc_desc: "St. Paul",
                state: "MN",
                valid_time: "2026-12-15 06:00:00+00",
                remarks: " ",
              },
            },
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [-91.4985, 44.8113] },
              properties: {
                descript: "Non-Tstm Wnd Gst",
                magnitude: "52",
                units: "mph",
                loc_desc: "Eau Claire",
                state: "WI",
                lsr_validtime: Date.parse("2026-12-15T10:30:00Z"),
                remarks: "Measured at airport",
              },
            },
          ],
        });
      }
      return new Response("Not found", { status: 404 });
    });

    const result = await fetchIemConvectiveContext(44.9778, -93.265);
    expect(result.degradedSources).toEqual([]);
    expect(result.localStormReports).toHaveLength(2);
    expect(result.localStormReports[0]).toMatchObject({
      type: "Non-Tstm Wnd Gst",
      magnitude: "52 mph",
      location: "Eau Claire, WI",
      remark: "Measured at airport",
    });
    expect(result.localStormReports[1]).toMatchObject({
      type: "Snow",
      magnitude: "2.5 inch",
      location: "St. Paul, MN",
      validAt: "2026-12-15T06:00:00Z",
      remark: null,
    });
  });

  it("falls back to IEM nationwide LSRs when NOAA LSR MapServer fails and caches fallback feed", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("day1otlk_cat.nolyr.geojson")) {
        return Response.json({ type: "FeatureCollection", features: [] });
      }
      if (url.includes("nws_local_storm_reports")) {
        return new Response("Service Unavailable", { status: 503 });
      }
      if (url.includes("lsr.geojson")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [-93.09, 44.9537] },
              properties: {
                typetext: "SNOW",
                magnitude: 2.5,
                unit: "Inch",
                city: "St. Paul",
                county: "Ramsey",
                state: "MN",
                valid: "2026-12-15T06:00:00Z",
              },
            },
          ],
        });
      }
      return new Response("Not found", { status: 404 });
    });

    const result = await fetchIemConvectiveContext(44.9778, -93.265);
    expect(result.degradedSources).toEqual([]);
    expect(result.localStormReports).toHaveLength(1);
    expect(result.localStormReports[0]?.location).toBe("St. Paul, Ramsey, MN");
  });

  it("formats raw NWS storm report types, magnitudes, and duplicate city/county locations cleanly", () => {
    expect(formatLsrType("NON-TSTM WND GST")).toBe("Wind Gust");
    expect(formatLsrType("Non-Tstm Wnd Gst")).toBe("Wind Gust");
    expect(formatLsrType("SNOW")).toBe("Snow");
    expect(formatLsrMagnitude("52 MPH")).toBe("52 mph");
    expect(formatLsrMagnitude("2.5 Inch")).toBe("2.5 in");
    expect(formatLsrLocation("Eau Claire, Eau Claire, WI")).toBe("Eau Claire, WI");
    expect(formatLsrLocation("St. Paul, Ramsey, MN")).toBe("St. Paul, Ramsey, MN");
  });

  it("formats raw SPC Day 1 category codes and GeoJSON labels into plain English", () => {
    expect(formatSpcCategory("TSTM")).toBe("Thunderstorm Risk");
    expect(formatSpcCategory("MRGL")).toBe("Marginal Risk");
    expect(formatSpcCategory("SLGT")).toBe("Slight Risk");
    expect(formatSpcCategory("ENH")).toBe("Enhanced Risk");
    expect(formatSpcCategory("MDT")).toBe("Moderate Risk");
    expect(formatSpcCategory("HIGH")).toBe("High Risk");

    expect(formatSpcCategory(" slgt ")).toBe("Slight Risk");
    expect(formatSpcCategory("mrgl")).toBe("Marginal Risk");
    expect(formatSpcCategory("GENERAL THUNDERSTORMS")).toBe("Thunderstorm Risk");
    expect(formatSpcCategory("General Thunderstorms Risk")).toBe("Thunderstorm Risk");
    expect(formatSpcCategory("Slight Risk")).toBe("Slight Risk");

    for (const empty of [
      "NONE",
      "none",
      "No Thunderstorm",
      "NO THUNDERSTORMS",
      "no thunderstorms",
      "NO TSTM",
      "NO SEVERE",
      "",
      "   ",
      null,
      undefined,
    ]) {
      expect(formatSpcCategory(empty)).toBeNull();
    }

    expect(formatSpcCategory("EXTREME WIND")).toBe("Extreme Wind");
  });

  it("detects renderable SPC outlook polygons while rejecting empty, non-finite, or non-risk geometries", () => {
    const fc = (geometry: unknown, properties: Record<string, unknown> = { LABEL: "SLGT" }) => ({
      type: "FeatureCollection",
      features: [{ type: "Feature", geometry, properties }],
    });
    const ring = [
      [
        [-94, 44],
        [-93, 44],
        [-93, 45],
        [-94, 44],
      ],
    ];

    expect(hasSpcOutlookPolygons(null)).toBe(false);
    expect(hasSpcOutlookPolygons(undefined)).toBe(false);
    expect(hasSpcOutlookPolygons({})).toBe(false);
    expect(hasSpcOutlookPolygons({ type: "FeatureCollection", features: [] })).toBe(false);
    expect(hasSpcOutlookPolygons(fc(null))).toBe(false);
    expect(hasSpcOutlookPolygons(fc({ type: "Polygon", coordinates: [] }))).toBe(false);
    expect(hasSpcOutlookPolygons(fc({ type: "Polygon", coordinates: [[]] }))).toBe(false);
    expect(hasSpcOutlookPolygons(fc({ type: "Polygon", coordinates: [[[]]] }))).toBe(false);
    expect(hasSpcOutlookPolygons(fc({ type: "GeometryCollection", geometries: [] }))).toBe(false);
    expect(
      hasSpcOutlookPolygons(
        fc({
          type: "GeometryCollection",
          geometries: [null, { type: "Polygon", coordinates: [] }],
        })
      )
    ).toBe(false);
    expect(
      hasSpcOutlookPolygons(
        fc({
          type: "Polygon",
          coordinates: [
            [
              [Number.NaN, 44],
              [Number.POSITIVE_INFINITY, 45],
              ["-94", "44"],
            ],
          ],
        })
      )
    ).toBe(false);
    expect(
      hasSpcOutlookPolygons(fc({ type: "Polygon", coordinates: ring }, { LABEL: "NONE" }))
    ).toBe(false);

    expect(
      hasSpcOutlookPolygons(fc({ type: "Polygon", coordinates: ring }, { LABEL: "MRGL" }))
    ).toBe(true);
    expect(
      hasSpcOutlookPolygons(fc({ type: "MultiPolygon", coordinates: [ring] }, { LABEL: "SLGT" }))
    ).toBe(true);
    expect(
      hasSpcOutlookPolygons(
        fc(
          {
            type: "GeometryCollection",
            geometries: [{ type: "Polygon", coordinates: ring }],
          },
          { LABEL: "TSTM" }
        )
      )
    ).toBe(true);
    expect(
      hasSpcOutlookPolygons(
        fc({ type: "Polygon", coordinates: ring }, { LABEL2: "General Thunderstorms" })
      )
    ).toBe(true);
  });

  it("derives highest active Day 1 SPC risk from official GeoJSON, respects holes & expiry, falls back to NOAA MapServer, and caches across cities", async () => {
    const nowMs = Date.parse("2026-12-21T17:00:00Z");
    const hole = [
      [-93.4, 44.8],
      [-93.1, 44.8],
      [-93.1, 45.1],
      [-93.4, 45.1],
      [-93.4, 44.8],
    ];
    const derived = deriveSpcDay1FromGeoJson(
      {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Polygon", coordinates: [MPLS_BOX] },
            properties: {
              LABEL: "HIGH",
              ISSUE_ISO: "2026-10-20T12:00:00Z",
              EXPIRE_ISO: "2026-10-21T12:00:00Z",
            },
          },
          {
            type: "Feature",
            geometry: { type: "Polygon", coordinates: [MPLS_BOX, hole] },
            properties: { LABEL: "MDT", EXPIRE: "202612221200" },
          },
          {
            type: "Feature",
            geometry: { type: "Polygon", coordinates: [MPLS_BOX] },
            properties: { LABEL: "TSTM", ISSUE: "202612211629", EXPIRE: "202612221200" },
          },
          {
            type: "Feature",
            geometry: { type: "MultiPolygon", coordinates: [[MPLS_BOX]] },
            properties: { LABEL: "ENH", ISSUE: "202612211629", EXPIRE: "202612221200" },
          },
        ],
      },
      44.9778,
      -93.265,
      nowMs
    );
    expect(derived.spcDay1Category).toBe("ENH");
    expect(derived.spcOutlooks).toHaveLength(2);
    expect(derived.spcOutlooks[0]?.issuedAt).toBe("2026-12-21T16:29:00Z");
    expect(derived.spcOutlooks[0]?.expiresAt).toBe("2026-12-22T12:00:00Z");

    // Falls back to official NOAA SPC_wx_outlks MapServer and normalizes lowercase label -> LABEL
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("day1otlk_cat.nolyr.geojson")) {
        return new Response("Down", { status: 503 });
      }
      if (url.includes("SPC_wx_outlks")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Polygon", coordinates: [MPLS_BOX] },
              properties: {
                label: "MRGL",
                label2: "Marginal Risk",
                issue: "202612211629",
                expire: "202612221200",
              },
            },
          ],
        });
      }
      if (url.includes("nws_local_storm_reports")) {
        return Response.json({ type: "FeatureCollection", features: [] });
      }
      return new Response("Not found", { status: 404 });
    });

    const fallbackSpc = await fetchIemConvectiveContext(44.9778, -93.265, undefined, nowMs);
    expect(fallbackSpc.degradedSources).toEqual([]);
    expect(fallbackSpc.spcDay1Category).toBe("MRGL");
    expect(hasSpcOutlookPolygons(fallbackSpc.spcDay1GeoJson)).toBe(true);

    // Records Zod parse failures when both primary and fallback return invalid payloads
    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("day1otlk_cat") || url.includes("SPC_wx_outlks")) {
        return Response.json({ notAFeatureCollection: true });
      }
      if (url.includes("nws_local_storm_reports") || url.includes("lsr.geojson")) {
        return Response.json({ badLsr: true });
      }
      return new Response("Not found", { status: 404 });
    });

    const failed = await fetchIemConvectiveContext(44.9778, -93.265, undefined, nowMs);
    expect(failed.spcDay1Category).toBeNull();
    expect(failed.degradedSources).toContain("SPC Day 1 Outlook (invalid payload)");
    expect(failed.degradedSources).toContain("NWS Local Storm Reports (invalid payload)");

    // Nationwide SPC Day 1 GeoJSON is cached once across distinct cities
    vi.restoreAllMocks();
    clearAllServerCaches();

    const env = process.env as Record<string, string | undefined>;
    const prevNodeEnv = env.NODE_ENV;
    const prevVitest = env.VITEST;
    env.NODE_ENV = "production";
    delete env.VITEST;
    try {
      let spcGeoCalls = 0;
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes("day1otlk_cat.nolyr.geojson")) {
          spcGeoCalls += 1;
          return Response.json({ type: "FeatureCollection", features: [] });
        }
        if (url.includes("nws_local_storm_reports")) {
          return Response.json({ type: "FeatureCollection", features: [] });
        }
        return new Response("Not found", { status: 404 });
      });

      const mplsRes = await getConvective(
        new Request("http://localhost/api/weather/convective?lat=44.9778&lon=-93.265")
      );
      const denverRes = await getConvective(
        new Request("http://localhost/api/weather/convective?lat=39.7392&lon=-104.9903")
      );
      expect(mplsRes.status).toBe(200);
      expect(denverRes.status).toBe(200);
      expect(spcGeoCalls).toBe(1);
    } finally {
      if (prevNodeEnv === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = prevNodeEnv;
      if (prevVitest === undefined) delete env.VITEST;
      else env.VITEST = prevVitest;
      clearAllServerCaches();
    }
  });

  it("builds regional NOAA MRMS radar frames with automatic fallbacks and pure WMS time parameters", () => {
    const conus = buildRadarLoopFrames(44.9778, -93.265);
    expect(conus).toHaveLength(11);
    expect(conus[10]).toMatchObject({
      id: "live",
      label: "Live",
      minutesAgo: 0,
      wmsLayers: "conus_bref_qcd",
      wmsTimeMode: "point",
    });
    expect(conus[10]?.fallbackSources?.[0]).toMatchObject({
      kind: "wms",
      layers: "radar_base_reflectivity_time",
      timeMode: "window",
    });
    expect(conus[10]?.fallbackSources?.[1]?.url).toContain("mesonet.agron.iastate.edu");

    const alaska = buildRadarLoopFrames(61.2181, -149.9003);
    expect(alaska[10]?.wmsLayers).toBe("alaska_bref_qcd");
    expect(alaska[10]?.fallbackSources?.[0]?.layers).toBe("radar_base_reflectivity_time");

    const hawaii = buildRadarLoopFrames(21.3069, -157.8583);
    expect(hawaii[10]?.wmsLayers).toBe("radar_base_reflectivity_time");
    expect(hawaii[10]?.fallbackSources?.[0]?.layers).toBe("hawaii_bref_qcd");

    const nowMs = Date.parse("2026-12-21T17:23:45Z");
    expect(formatRadarWmsTime(0, "point", nowMs)).toBeUndefined();
    expect(formatRadarWmsTime(0, "window", nowMs)).toBeUndefined();
    expect(formatRadarWmsTime(15, "point", nowMs)).toBe("2026-12-21T17:05:00Z");
    expect(formatRadarWmsTime(15, "window", nowMs)).toBe(
      "2026-12-21T16:59:00Z/2026-12-21T17:09:00Z"
    );

    expect(computeFramesToMount(10, 11, false)).toEqual([10]);
    expect(computeFramesToMount(10, 11, true)).toEqual([10, 0, 1]);
    expect(computeFramesToMount(4, 11, true)).toEqual([4, 5, 6]);
    expect(computeFramesToMount(0, 0, true)).toEqual([]);
  });
});
