import { describe, expect, it } from "vitest";
import {
  classifyTouchScrubAxis,
  computeXTickIndices,
  formatChartTick,
} from "@/components/charts/chart-utils";

describe("chart-utils", () => {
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
});
