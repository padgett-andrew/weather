import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWpcWinterMap, pointInWinterGeometry } from "@/providers/wpc/client";

const BOX_RING = [
  [-95, 43],
  [-91, 43],
  [-91, 47],
  [-95, 47],
  [-95, 43],
];

const INNER_RING = [
  [-94, 44],
  [-92.5, 44],
  [-92.5, 46],
  [-94, 46],
  [-94, 44],
];

const SOUTH_ONLY_RING = [
  [-94.5, 41],
  [-93, 41],
  [-93, 42.5],
  [-94.5, 42.5],
  [-94.5, 41],
];

describe("WPC winter map provider & regional snowfall grid", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("evaluates point-in-polygon accurately including polygon holes and multipolygons", () => {
    expect(
      pointInWinterGeometry(-93.265, 44.9778, { type: "Polygon", coordinates: [BOX_RING] })
    ).toBe(true);
    expect(
      pointInWinterGeometry(-93.265, 44.9778, { type: "Polygon", coordinates: [SOUTH_ONLY_RING] })
    ).toBe(false);
    // Inside outer ring, but also inside hole -> false
    expect(
      pointInWinterGeometry(-93.265, 44.9778, {
        type: "Polygon",
        coordinates: [BOX_RING, INNER_RING],
      })
    ).toBe(false);
    expect(
      pointInWinterGeometry(-93.265, 44.9778, {
        type: "MultiPolygon",
        coordinates: [[SOUTH_ONLY_RING], [INNER_RING]],
      })
    ).toBe(true);
  });

  it("assembles active PWPF bands, WSO Days 1-4, National Forecast Chart, point odds, and 5x5 regional grid", async () => {
    const calledUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("wpc_prob_winter_precip/MapServer/11/query")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              geometry: { type: "Polygon", coordinates: [BOX_RING] },
              properties: {
                dn: 1,
                outlook: "Slight (10-39%)",
                start_time: "2026-12-23 00:00:00",
                end_time: "2026-12-24 00:00:00",
              },
            },
            {
              geometry: { type: "Polygon", coordinates: [INNER_RING] },
              properties: {
                dn: 2,
                outlook: "Moderate (40-69%)",
                start_time: "2026-12-23 00:00:00",
                end_time: "2026-12-24 00:00:00",
              },
            },
            {
              geometry: { type: "Polygon", coordinates: [SOUTH_ONLY_RING] },
              properties: {
                dn: 3,
                outlook: "High (70-100%)",
                start_time: "2026-12-23 00:00:00",
                end_time: "2026-12-24 00:00:00",
              },
            },
          ],
        });
      }
      if (url.includes("wpc_prob_winter_precip/MapServer/12/query")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              geometry: { type: "Polygon", coordinates: [BOX_RING] },
              properties: {
                dn: 1,
                outlook: "Slight (10-39%)",
                start_time: "2026-12-23 00:00:00",
                end_time: "2026-12-24 00:00:00",
              },
            },
          ],
        });
      }
      if (url.includes("wpc_winter_storm_outlook/MapServer/5/query")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              geometry: { type: "Polygon", coordinates: [BOX_RING] },
              properties: {
                outlook: "30% Probability of Exceeding Warning Criteria",
                valid_time: "12Z Thu Dec 24 2026",
              },
            },
            {
              geometry: { type: "Polygon", coordinates: [SOUTH_ONLY_RING] },
              properties: {
                outlook: "50% Probability of Exceeding Warning Criteria",
                valid_time: "12Z Thu Dec 24 2026",
              },
            },
          ],
        });
      }
      if (url.includes("natl_fcst_wx_chart/MapServer/25/query")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              geometry: { type: "Point", coordinates: [-93.5, 41.8] },
              properties: { feat: "Low Valid", popupconte: "Low Valid 998 hPa" },
            },
          ],
        });
      }
      if (url.includes("natl_fcst_wx_chart/MapServer/26/query")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              geometry: {
                type: "LineString",
                coordinates: [
                  [-95, 42],
                  [-91, 45],
                ],
              },
              properties: { feat: "Cold Front Valid" },
            },
          ],
        });
      }
      if (url.includes("natl_fcst_wx_chart/MapServer/29/query")) {
        return Response.json({
          type: "FeatureCollection",
          features: [
            {
              geometry: { type: "Polygon", coordinates: [INNER_RING] },
              properties: { feat: "Day 3 Rain/Snow Area Issued by WPC" },
            },
          ],
        });
      }
      if (url.includes("api.open-meteo.com/v1/forecast")) {
        return Response.json(
          Array.from({ length: 25 }, (_, i) => ({
            latitude: 41.5 + Math.floor(i / 5) * 1.75,
            longitude: -97.7 + (i % 5) * 2.25,
            daily: {
              time: ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"],
              // 5th element (2.54 cm) sits outside the 4-day (96h) window and must be excluded
              snowfall_sum: i === 0 ? [null, null, null, null, null] : [0, 0, 0, 12.7, 2.54],
              rain_sum: [0, 0, 0, 2.54, 0],
              precipitation_sum: [0, 0, 0, 12.7, 2.54],
            },
          }))
        );
      }
      return Response.json({ type: "FeatureCollection", features: [] });
    });

    const res = await fetchWpcWinterMap(
      44.9778,
      -93.265,
      "America/Chicago",
      Date.parse("2026-12-21T01:00:00Z")
    );

    expect(res.degradedSources).toEqual([]);
    expect(res.activePwpfDay).toBe(3);
    expect(res.activeChartDay).toBe(3);
    expect(res.pwpfBands).toHaveLength(4);
    expect(res.wsoBands).toHaveLength(2);
    expect(res.chartCenters).toEqual([
      { kind: "low", day: 3, pressureHpa: 998, lat: 41.8, lon: -93.5 },
    ]);
    expect(res.chartFronts[0]?.kind).toBe("cold");
    expect(res.pointOdds).toEqual({
      snow4PctRange: "40–69%",
      snow8PctRange: "10–39%",
      snow12PctRange: null,
      ice025PctRange: null,
      wsoPct: 30,
      activeDay: 3,
      precipTypeAtPoint: "mix",
    });
    expect(res.regionalGrid).toHaveLength(25);
    // Missing grid point stays null (never coerced to 0); 4-day cap sums 12.7 cm = 5 in (excludes day 5)
    expect(res.regionalGrid[0]?.snow96hIn).toBeNull();
    expect(res.regionalGrid[12]?.snow96hIn).toBe(5);
    expect(
      calledUrls.some((u) => u.includes("models=ncep_nbm_conus") && u.includes("forecast_days=4"))
    ).toBe(true);
  });

  it("degrades gracefully per sub-source, skips regional grid when quiet, and omits ncep_nbm_conus outside CONUS when active", async () => {
    const calledUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("wpc_winter_storm_outlook")) {
        return new Response("Unavailable", { status: 503 });
      }
      if (url.includes("wpc_prob_winter_precip/MapServer/4/query")) {
        return new Response("Unavailable", { status: 503 });
      }
      if (url.includes("api.open-meteo.com/v1/forecast")) {
        return Response.json([
          {
            latitude: 61.2,
            longitude: -149.9,
            daily: {
              time: ["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23"],
              snowfall_sum: [0, 5.08, 0, 0],
              rain_sum: [0, 0, 0, 0],
              precipitation_sum: [0, 5.08, 0, 0],
            },
          },
        ]);
      }
      return Response.json({ type: "FeatureCollection", features: [] });
    });

    // Quiet call with no active WPC winter bands skips the Open-Meteo regional grid completely
    const quietRes = await fetchWpcWinterMap(61.2181, -149.9003, "America/Anchorage");
    expect(quietRes.degradedSources.some((d) => d.includes("WPC Winter Storm Outlook"))).toBe(true);
    expect(quietRes.degradedSources).toContain("WPC Snowfall Probabilities (partial)");
    expect(quietRes.regionalGrid).toHaveLength(0);
    expect(calledUrls.some((u) => u.includes("api.open-meteo.com/v1/forecast"))).toBe(false);

    // Explicit/active winter grid request fetches 3x3 grid omitting ncep_nbm_conus outside CONUS
    const activeRes = await fetchWpcWinterMap(61.2181, -149.9003, "America/Anchorage", Date.now(), {
      includeRegionalGrid: true,
    });
    expect(activeRes.regionalGrid).toHaveLength(1);
    expect(activeRes.regionalGrid[0]?.snow96hIn).toBe(2);
    expect(calledUrls.some((u) => u.includes("ncep_nbm_conus"))).toBe(false);
  });
});
