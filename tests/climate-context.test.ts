import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/weather/climate/route";
import {
  compareWithClimatology,
  extractDailyRecords,
  parseAcisNumber,
} from "@/services/climate-context";

describe("Minneapolis daily climatology & record detection", () => {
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
      climate: { normalHighF: number | null; recordHighF: number | null; recordHighYear: number | null };
      degradedSources: string[];
    };
    expect(body.climate.normalHighF).toBe(39);
    expect(body.climate.recordHighF).toBe(68);
    expect(body.climate.recordHighYear).toBe(1939);
    expect(body.degradedSources).toHaveLength(0);
  });
});
