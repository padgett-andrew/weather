import { describe, expect, it } from "vitest";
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
});
