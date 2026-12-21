import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  computeAxisBounds,
  computePrecipRateAxisMax,
  computeSnowRateAxisMax,
  formatReadoutValue,
} from "@/components/charts/chart-bounds";
import {
  classifyTouchScrubAxis,
  computeXTickIndices,
  formatChartTick,
} from "@/components/charts/chart-utils";
import { buildModelComparisonChartData } from "@/components/ModelComparison";
import type { ModelsApiResponse } from "@/lib/types/dashboard";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

describe("chart utilities, dual-axis precip bounds & full-resolution model series", () => {
  it("keeps X ticks sparse and collision-free on narrow mobile widths", () => {
    const mobileTicks = computeXTickIndices(24, 300, 68);
    expect(mobileTicks[0]).toBe(0);
    expect(mobileTicks[mobileTicks.length - 1]).toBe(23);
    expect(mobileTicks.length).toBeLessThanOrEqual(5);

    // Ensure the last two ticks never crowd closer than 65% of minSpacingPx
    const prev = mobileTicks[mobileTicks.length - 2]!;
    const last = mobileTicks[mobileTicks.length - 1]!;
    const gapPx = ((last - prev) / 23) * 300;
    expect(gapPx).toBeGreaterThanOrEqual(68 * 0.65);
  });

  it("handles small label counts cleanly", () => {
    expect(computeXTickIndices(0, 300)).toEqual([]);
    expect(computeXTickIndices(1, 300)).toEqual([0]);
    expect(computeXTickIndices(3, 300)).toEqual([0, 1, 2]);
  });

  it("classifies horizontal touch drag vs vertical scroll intent", () => {
    expect(classifyTouchScrubAxis(100, 100, 103, 102)).toBe("pending");
    expect(classifyTouchScrubAxis(100, 100, 118, 103)).toBe("horizontal");
    expect(classifyTouchScrubAxis(100, 100, 103, 120)).toBe("vertical");
  });

  it("formats Y ticks with sensible precision based on range", () => {
    expect(formatChartTick(72.4, 50, 80, "°")).toBe("72°");
    expect(formatChartTick(0.25, 0, 1, '"')).toBe('0.25"');
    expect(formatChartTick(0.015, 0, 0.05, '"')).toBe('0.015"');
  });

  it("scales ForecastGraphs precip and snowfall rates on an independent right-hand inch axis without * 100 conflation", () => {
    expect(computePrecipRateAxisMax([0, 0.05, null])).toBe(0.25);
    expect(computePrecipRateAxisMax([0, 0.25])).toBe(0.25);
    expect(computePrecipRateAxisMax([0.1, 0.35])).toBe(0.5);
    expect(computePrecipRateAxisMax([0.2, 1.2])).toBe(1.5);

    expect(computeSnowRateAxisMax([0, 0.2, null])).toBe(0.5);
    expect(computeSnowRateAxisMax([0.4, 0.8])).toBe(1.0);
    expect(computeSnowRateAxisMax([0.5, 1.2])).toBe(1.5);
    expect(computeSnowRateAxisMax([0.5, 2.4])).toBe(2.5);
    expect(computeSnowRateAxisMax([0.5, 3.2])).toBe(4);

    const fgSrc = read("src/components/ForecastGraphs.tsx");
    const specSrc = read("src/components/forecast-chart-spec.ts");
    expect(fgSrc).not.toContain("precipIn * 100");
    expect(fgSrc).toContain("yRightUnit={chartSpec().yRightUnit}");
    expect(specSrc).not.toContain("precipIn * 100");
    expect(specSrc).toContain('yAxis: "right"');
    expect(specSrc).toContain("computePrecipRateAxisMax");
    expect(specSrc).toContain("computeSnowRateAxisMax");
  });

  it("preserves odd-hour convective precipitation spikes and accumulates snow series with null preservation in ModelComparison", () => {
    const modelsData: ModelsApiResponse = {
      lat: 44.9778,
      lon: -93.265,
      timezone: "America/Chicago",
      times: ["2026-12-17T15:00", "2026-12-17T16:00", "2026-12-17T17:00", "2026-12-17T18:00"],
      models: [
        {
          modelId: "ncep_hrrr_conus",
          label: "HRRR",
          status: "ok",
          qpf24hIn: 1.15,
          qpf48hIn: 1.15,
          qpf72hIn: null,
          qpf96hIn: null,
          snow24hIn: 1.5,
          snow48hIn: 1.5,
          snow72hIn: null,
          snow96hIn: null,
          minTemp24hF: 55,
          maxTemp24hF: 78,
          maxGust24hMph: 45,
          peakCape24hJKg: 2200,
          hourlyPrecipIn: [0, 0.85, 0, 0.3],
          hourlySnowIn: [0.5, 1.0, null, null],
          hourlyTempF: [72, 78, 70, 66],
        },
      ],
      primarySeries: null,
      winter: null,
      degradedSources: [],
      fetchedAt: "2026-12-17T21:00:00Z",
    };

    const precipChart = buildModelComparisonChartData(modelsData, "precip", () => "#e5929a");
    expect(precipChart.labels).toHaveLength(4);
    expect(precipChart.series[0]?.values).toEqual([0, 0.85, 0, 0.3]);

    const tempChart = buildModelComparisonChartData(modelsData, "temp", () => "#e5929a");
    expect(tempChart.series[0]?.values).toEqual([72, 78, 70, 66]);

    const snowChart = buildModelComparisonChartData(modelsData, "snow", () => "#6ec2b9");
    expect(snowChart.series[0]?.values).toEqual([0.5, 1.5, null, null]);

    const mcSrc = read("src/components/ModelComparison.tsx");
    expect(mcSrc).not.toContain("idx % 2 === 0");
  });

  it("keeps computeAxisBounds non-negative when explicitMin=0 on all-zero flat series", () => {
    expect(computeAxisBounds([0, 0, 0], 0)).toEqual({ min: 0, max: 1 });
    expect(computeAxisBounds([5, 5], 0, 10)).toEqual({ min: 0, max: 10 });
    expect(computeAxisBounds([42, 42])).toEqual({ min: 41, max: 43 });
  });

  it("formats temperature, percentage, and wind readouts consistently as integers while keeping precip decimals", () => {
    expect(formatReadoutValue(6.8, "°", false)).toBe("7°");
    expect(formatReadoutValue(-3.4, "°", false)).toBe("-3°");
    expect(formatReadoutValue(6.8, "°", true)).toBe("7°");
    expect(formatReadoutValue(12.6, " mph", false)).toBe("13 mph");
    expect(formatReadoutValue(44.6, "%", false)).toBe("45%");
    expect(formatReadoutValue(0.15, '"', false)).toBe('0.15"');
  });
});
