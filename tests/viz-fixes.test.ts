import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computePrecipRateAxisMax } from "@/components/charts/chart-bounds";
import { buildModelComparisonChartData } from "@/components/ModelComparison";
import type { ModelsApiResponse } from "@/lib/types/dashboard";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

describe("Data-visualization & doc fixes (P1)", () => {
  it("scales ForecastGraphs precip amount on an independent right-hand inch axis without * 100 conflation", () => {
    expect(computePrecipRateAxisMax([0, 0.05, null])).toBe(0.25);
    expect(computePrecipRateAxisMax([0, 0.25])).toBe(0.25);
    expect(computePrecipRateAxisMax([0.1, 0.35])).toBe(0.5);
    expect(computePrecipRateAxisMax([0.2, 1.2])).toBe(1.5);

    const fgSrc = read("src/components/ForecastGraphs.tsx");
    expect(fgSrc).not.toContain("precipIn * 100");
    expect(fgSrc).toContain('yAxis: "right"');
    expect(fgSrc).toContain("yRightUnit={chartSpec().yRightUnit}");
    expect(fgSrc).toContain("computePrecipRateAxisMax");
  });

  it("preserves odd-hour convective precipitation spikes in ModelComparison without idx % 2 === 0 aliasing", () => {
    const modelsData: ModelsApiResponse = {
      lat: 44.9778,
      lon: -93.265,
      timezone: "America/Chicago",
      times: [
        "2026-12-17T15:00",
        "2026-12-17T16:00",
        "2026-12-17T17:00",
        "2026-12-17T18:00",
      ],
      models: [
        {
          modelId: "ncep_hrrr_conus",
          label: "HRRR",
          status: "ok",
          qpf24hIn: 1.15,
          qpf48hIn: 1.15,
          snow24hIn: 0,
          snow48hIn: 0,
          minTemp24hF: 55,
          maxTemp24hF: 78,
          maxGust24hMph: 45,
          peakCape24hJKg: 2200,
          // Convective bursts strictly on odd indices 1 and 3
          hourlyPrecipIn: [0, 0.85, 0, 0.3],
          hourlyTempF: [72, 78, 70, 66],
        },
      ],
      primarySeries: null,
      winter: null,
      degradedSources: [],
      fetchedAt: "2026-12-17T21:00:00Z",
    };

    const precipChart = buildModelComparisonChartData(
      modelsData,
      "precip",
      () => "#e5929a"
    );
    expect(precipChart.labels).toHaveLength(4);
    expect(precipChart.series[0]?.values).toEqual([0, 0.85, 0, 0.3]);

    const tempChart = buildModelComparisonChartData(
      modelsData,
      "temp",
      () => "#e5929a"
    );
    expect(tempChart.series[0]?.values).toEqual([72, 78, 70, 66]);

    const mcSrc = read("src/components/ModelComparison.tsx");
    expect(mcSrc).not.toContain("idx % 2 === 0");
  });

  it("disables scrollWheelZoom by default in RadarMapInner", () => {
    const radarInner = read("src/components/RadarMapInner.tsx");
    expect(radarInner).toContain("scrollWheelZoom: false");
  });

  it("aligns README.md with weather.apadgett.com and Node 24 / node:24-alpine", () => {
    const readme = read("README.md");
    expect(readme).toContain("weather.apadgett.com");
    expect(readme).toContain("node:24-alpine");
    expect(readme).not.toContain("MSP Meteo");
    expect(readme).not.toContain("node:22-alpine");
  });
});
