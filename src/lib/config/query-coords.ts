import { coordinatesSchema, MINNEAPOLIS_LOCATION, timezoneSchema } from "./locations";

export type CoordParseResult =
  { ok: true; lat: number; lon: number; timezone: string } | { ok: false; error: string };

export function parseLocationQuery(url: string): CoordParseResult {
  const { searchParams } = new URL(url);
  const rawLat = searchParams.get("lat");
  const rawLon = searchParams.get("lon");
  const rawTz = searchParams.get("tz");

  let timezone = MINNEAPOLIS_LOCATION.timezone;
  if (rawTz) {
    const tzParsed = timezoneSchema.safeParse(rawTz);
    if (!tzParsed.success) {
      return { ok: false, error: "Invalid timezone identifier." };
    }
    timezone = tzParsed.data;
  }

  if (rawLat === null && rawLon === null) {
    return {
      ok: true,
      lat: MINNEAPOLIS_LOCATION.lat,
      lon: MINNEAPOLIS_LOCATION.lon,
      timezone,
    };
  }

  const parsed = coordinatesSchema.safeParse({ lat: rawLat, lon: rawLon });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Invalid coordinates: lat must be -90..90 and lon must be -180..180.",
    };
  }

  return {
    ok: true,
    lat: parsed.data.lat,
    lon: parsed.data.lon,
    timezone,
  };
}
