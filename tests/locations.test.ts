import { describe, expect, it } from "vitest";
import {
  coordinatesSchema,
  isNearMinneapolis,
  locationConfigSchema,
  MINNEAPOLIS_LOCATION,
  nwsOfficeAllowlistSchema,
  timezoneSchema,
} from "@/lib/config/locations";

describe("Location configuration & validation schemas", () => {
  it("defines MPX, KMPX, and the four Twin Cities metro stations", () => {
    expect(MINNEAPOLIS_LOCATION.nwsOffice).toBe("MPX");
    expect(MINNEAPOLIS_LOCATION.nexradSite).toBe("KMPX");
    expect(MINNEAPOLIS_LOCATION.stations.map((s) => s.id)).toEqual([
      "KMSP",
      "KMIC",
      "KSTP",
      "KFCM",
    ]);
    expect(isNearMinneapolis(MINNEAPOLIS_LOCATION.lat, MINNEAPOLIS_LOCATION.lon)).toBe(true);
    expect(isNearMinneapolis(39.7392, -104.9903)).toBe(false);
  });

  it("validates US coordinates and rejects out-of-bounds or non-finite inputs", () => {
    const valid = coordinatesSchema.safeParse({
      lat: MINNEAPOLIS_LOCATION.lat,
      lon: MINNEAPOLIS_LOCATION.lon,
    });
    expect(valid.success).toBe(true);

    expect(coordinatesSchema.safeParse({ lat: 95, lon: 200 }).success).toBe(false);
    expect(coordinatesSchema.safeParse({ lat: Number.NaN, lon: -93 }).success).toBe(false);
  });

  it("validates official NWS offices, real IANA timezones, and stored LocationConfig payloads", () => {
    expect(nwsOfficeAllowlistSchema.safeParse("MPX").success).toBe(true);
    expect(nwsOfficeAllowlistSchema.safeParse("ZZZ").success).toBe(false);

    expect(timezoneSchema.safeParse("America/Chicago").success).toBe(true);
    expect(timezoneSchema.safeParse("Pacific/Honolulu").success).toBe(true);
    expect(timezoneSchema.safeParse("Foo/Bar").success).toBe(false);

    expect(locationConfigSchema.safeParse(MINNEAPOLIS_LOCATION).success).toBe(true);
    expect(
      locationConfigSchema.safeParse({ ...MINNEAPOLIS_LOCATION, timezone: "Foo/Bar" }).success
    ).toBe(false);
    expect(
      locationConfigSchema.safeParse({ ...MINNEAPOLIS_LOCATION, nwsOffice: "ZZZ" }).success
    ).toBe(false);
  });
});
