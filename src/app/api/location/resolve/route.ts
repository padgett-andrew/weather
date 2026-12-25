import { coordinatesSchema, timezoneSchema } from "@/lib/config/locations";
import { loadCachedResolvedLocation } from "@/services/application/secondary-weather-loaders";
import { getRequestWaitUntil } from "@/services/application/server-cache";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = coordinatesSchema.safeParse({
    lat: searchParams.get("lat"),
    lon: searchParams.get("lon"),
  });

  if (!parsed.success) {
    return Response.json(
      { error: "Coordinates must be valid latitude (-90..90) and longitude (-180..180)." },
      { status: 400, headers: NO_STORE }
    );
  }

  const rawName = searchParams.get("name");
  const rawState = searchParams.get("state");
  const rawTz = searchParams.get("tz");
  const name = rawName ? Array.from(rawName).slice(0, 60).join("") : undefined;
  const state = rawState ? Array.from(rawState).slice(0, 40).join("") : undefined;
  const tzParsed = rawTz ? timezoneSchema.safeParse(rawTz) : null;
  const timezone = tzParsed?.success ? tzParsed.data : undefined;

  try {
    const { value: payload, cacheStatus } = await loadCachedResolvedLocation({
      lat: parsed.data.lat,
      lon: parsed.data.lon,
      name,
      state,
      timezone,
      waitUntil: getRequestWaitUntil(request),
    });

    return Response.json(payload, {
      headers: {
        "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=86400",
        "X-Cache": cacheStatus,
      },
    });
  } catch {
    return Response.json(
      { error: "Could not resolve location right now." },
      { status: 502, headers: NO_STORE }
    );
  }
}
