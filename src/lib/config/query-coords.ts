import { MINNEAPOLIS_LOCATION, coordinatesSchema } from "./locations";

export type CoordParseResult =
  | { ok: true; lat: number; lon: number; timezone: string }
  | { ok: false; error: string };

export function parseLocationQuery(url: string): CoordParseResult {
  const { searchParams } = new URL(url);
  const rawLat = searchParams.get("lat");
  const rawLon = searchParams.get("lon");

  if (rawLat === null && rawLon === null) {
    return {
      ok: true,
      lat: MINNEAPOLIS_LOCATION.lat,
      lon: MINNEAPOLIS_LOCATION.lon,
      timezone: MINNEAPOLIS_LOCATION.timezone,
    };
  }

  const parsed = coordinatesSchema.safeParse({ lat: rawLat, lon: rawLon });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Invalid coordinates: lat must be 24..50 and lon must be -125..-66.",
    };
  }

  return {
    ok: true,
    lat: parsed.data.lat,
    lon: parsed.data.lon,
    timezone: MINNEAPOLIS_LOCATION.timezone,
  };
}
