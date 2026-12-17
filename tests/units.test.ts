import { describe, expect, it } from "vitest";
import { formatClockTime, isTimestampStale } from "@/lib/types/dashboard";
import {
  cToF,
  cmToIn,
  kmhToMph,
  mToFt,
  mmToIn,
  msToMph,
  paToHpa,
} from "@/services/units";

describe("unit conversions preserve null vs zero", () => {
  it("converts 0°C to 32°F without treating 0 as missing", () => {
    expect(cToF(0)).toBe(32);
    expect(cToF(-10)).toBe(14);
    expect(cToF(null)).toBeNull();
    expect(cToF(undefined)).toBeNull();
  });

  it("converts precipitation and snowfall accurately while preserving null", () => {
    expect(mmToIn(0)).toBe(0);
    expect(mmToIn(25.4)).toBe(1);
    expect(mmToIn(null)).toBeNull();

    expect(cmToIn(0)).toBe(0);
    expect(cmToIn(15.24)).toBe(6);
    expect(cmToIn(null)).toBeNull();
  });

  it("converts wind, pressure, and altitude accurately", () => {
    expect(kmhToMph(0)).toBe(0);
    expect(kmhToMph(100)).toBe(62.1);
    expect(msToMph(10)).toBe(22.4);
    expect(paToHpa(101325)).toBe(1013.3);
    expect(mToFt(1000)).toBe(3281);
    expect(mToFt(null)).toBeNull();
  });

  it("formats clock times using the provided location timezone", () => {
    const iso = "2026-07-15T18:00:00Z";
    const pacific = formatClockTime(iso, "America/Los_Angeles");
    const eastern = formatClockTime(iso, "America/New_York");
    expect(pacific).toContain("11:00 AM");
    expect(eastern).toContain("2:00 PM");
    expect(formatClockTime(null, "America/Denver")).toBe("—");
  });

  it("detects stale vs fresh observation timestamps safely", () => {
    const fresh = new Date(Date.now() - 15 * 60_000).toISOString();
    const stale = new Date(Date.now() - 120 * 60_000).toISOString();
    expect(isTimestampStale(fresh)).toBe(false);
    expect(isTimestampStale(stale)).toBe(true);
    expect(isTimestampStale(null)).toBe(false);
    expect(isTimestampStale("invalid")).toBe(false);
  });
});
