import { describe, expect, it } from "vitest";
import {
  ALLOWED_STATION_IDS,
  MINNEAPOLIS_LOCATION,
  coordinatesSchema,
  stationIdSchema,
} from "@/lib/config/locations";

describe("Minneapolis location configuration", () => {
  it("defines MPX, KMPX, and the four Twin Cities metro stations", () => {
    expect(MINNEAPOLIS_LOCATION.nwsOffice).toBe("MPX");
    expect(MINNEAPOLIS_LOCATION.nexradSite).toBe("KMPX");
    expect(ALLOWED_STATION_IDS).toEqual(["KMSP", "KMIC", "KSTP", "KFCM"]);
  });

  it("validates CONUS coordinates and rejects out-of-bounds inputs", () => {
    const valid = coordinatesSchema.safeParse({
      lat: MINNEAPOLIS_LOCATION.lat,
      lon: MINNEAPOLIS_LOCATION.lon,
    });
    expect(valid.success).toBe(true);

    const invalid = coordinatesSchema.safeParse({ lat: 95, lon: 200 });
    expect(invalid.success).toBe(false);
  });

  it("enforces the station ID allowlist", () => {
    expect(stationIdSchema.safeParse("KMSP").success).toBe(true);
    expect(stationIdSchema.safeParse("KORD").success).toBe(false);
  });
});
