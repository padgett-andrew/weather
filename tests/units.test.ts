import { describe, expect, it } from "vitest";
import { formatClockTime, isTimestampStale } from "@/lib/types/dashboard";
import { nwsWindToMph } from "@/providers/nws/client";
import { summarizeMetroSpread } from "@/services/domain/metro-spread";
import {
  cmToIn,
  cToF,
  kmhToMph,
  ktToMph,
  mmToIn,
  msToMph,
  mToFt,
  paToHpa,
} from "@/services/domain/units";

describe("unit conversions preserve null vs zero", () => {
  it("converts 0°C to 32°F without treating 0 as missing", () => {
    expect(cToF(0)).toBe(32);
    expect(cToF(-10)).toBe(14);
    expect(cToF(null)).toBeNull();
    expect(cToF(undefined)).toBeNull();
    expect(cToF(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("converts precipitation and snowfall accurately while preserving null", () => {
    expect(mmToIn(0)).toBe(0);
    expect(mmToIn(25.4)).toBe(1);
    expect(mmToIn(null)).toBeNull();

    expect(cmToIn(0)).toBe(0);
    expect(cmToIn(15.24)).toBe(6);
    expect(cmToIn(null)).toBeNull();
  });

  it("converts wind (km/h, m/s, kt, mph), pressure, and altitude accurately", () => {
    expect(kmhToMph(0)).toBe(0);
    expect(kmhToMph(100)).toBe(62.1);
    expect(msToMph(10)).toBe(22.4);
    expect(ktToMph(20)).toBe(23);
    expect(paToHpa(101325)).toBe(1013.3);
    expect(mToFt(1000)).toBe(3281);
    expect(mToFt(null)).toBeNull();

    expect(nwsWindToMph({ value: 20, unitCode: "wmoUnit:kt" })).toBe(23);
    expect(nwsWindToMph({ value: 18.4, unitCode: "wmoUnit:mi_h-1" })).toBe(18.4);
    expect(nwsWindToMph({ value: 10, unitCode: "wmoUnit:m_s-1" })).toBe(22.4);
    expect(
      nwsWindToMph({ value: Number.POSITIVE_INFINITY, unitCode: "wmoUnit:km_h-1" })
    ).toBeNull();
  });

  it("never fabricates maxGustMph from steady wind speeds in summarizeMetroSpread", () => {
    const spread = summarizeMetroSpread(
      [
        {
          stationId: "KMSP",
          stationName: "MSP",
          role: "primary",
          observedAt: null,
          tempF: 42,
          dewpointF: 30,
          windMph: 14,
          windGustMph: null,
          windDirDeg: 270,
          pressureHpa: 1015,
          visibilityMi: 10,
          textDescription: "Clear",
          status: "ok",
        },
        {
          stationId: "KMIC",
          stationName: "Crystal",
          role: "reliever",
          observedAt: null,
          tempF: 40,
          dewpointF: 29,
          windMph: 20,
          windGustMph: null,
          windDirDeg: 280,
          pressureHpa: 1015,
          visibilityMi: 10,
          textDescription: "Clear",
          status: "ok",
        },
      ],
      "KMSP"
    );
    expect(spread.maxGustMph).toBeNull();
    expect(spread.tempSpreadF).toBe(2);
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
