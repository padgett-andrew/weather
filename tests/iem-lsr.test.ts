import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchIemConvectiveContext } from "@/providers/iem/client";
import {
  formatLsrLocation,
  formatLsrMagnitude,
  formatLsrType,
  formatSpcCategory,
  hasSpcOutlookPolygons,
  haversineMiles,
} from "@/services/domain/convective-format";

describe("IEM Local Storm Reports spatial filtering & SPC formatting", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("computes accurate haversine distances in miles", () => {
    // Minneapolis to St. Paul (~9-10 mi)
    const mplsToStPaul = haversineMiles(44.9778, -93.265, 44.9537, -93.09);
    expect(mplsToStPaul).toBeGreaterThan(7);
    expect(mplsToStPaul).toBeLessThan(12);

    // Minneapolis to Eau Claire, WI (~88 mi — inside 100 mi radius)
    const mplsToEauClaire = haversineMiles(44.9778, -93.265, 44.8113, -91.4985);
    expect(mplsToEauClaire).toBeGreaterThan(80);
    expect(mplsToEauClaire).toBeLessThan(95);

    // Minneapolis to Champaign, IL (~410 mi — outside 100 mi radius)
    const mplsToChampaign = haversineMiles(44.9778, -93.265, 40.31, -88.15);
    expect(mplsToChampaign).toBeGreaterThan(380);
  });

  it("filters nationwide IEM LSR feed to <= 100 mi and sorts newest first", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("spcoutlook.py")) {
        return Response.json({ outlooks: [{ day: 1, threshold: "NONE" }] });
      }
      if (url.includes("day1otlk_cat.nolyr.geojson")) {
        return Response.json({ type: "FeatureCollection", features: [] });
      }
      if (url.includes("lsr.geojson")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [-88.15, 40.31] },
              properties: {
                typetext: "SNOW",
                magnitude: 3,
                unit: "Inch",
                city: "1 NE Rantoul",
                county: "Champaign",
                state: "IL",
                valid: "2026-12-15T12:00:00Z",
              },
            },
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [-72.09, 44.45] },
              properties: {
                typetext: "NON-TSTM WND GST",
                magnitude: 21,
                unit: "MPH",
                city: "1 S North Danville",
                county: "Caledonia",
                state: "VT",
                valid: "2026-12-15T11:00:00Z",
              },
            },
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
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [-91.4985, 44.8113] },
              properties: {
                typetext: "SNOW",
                magnitude: 4,
                unit: "Inch",
                city: "Eau Claire",
                county: "Eau Claire",
                state: "WI",
                valid: "2026-12-15T10:30:00Z",
              },
            },
          ],
        });
      }
      return new Response("Not found", { status: 404 });
    });

    const result = await fetchIemConvectiveContext(44.9778, -93.265);
    expect(result.localStormReports).toHaveLength(2);
    // Newest first (Eau Claire 10:30Z before St. Paul 06:00Z)
    expect(result.localStormReports[0]?.location).toBe("Eau Claire, Eau Claire, WI");
    expect(result.localStormReports[1]?.location).toBe("St. Paul, Ramsey, MN");
  });

  it("formats raw NWS storm report types, magnitudes, and duplicate city/county locations cleanly", () => {
    expect(formatLsrType("NON-TSTM WND GST")).toBe("Wind Gust");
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
});
