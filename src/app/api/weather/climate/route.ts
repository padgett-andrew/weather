import { icaoStationSchema } from "@/lib/config/locations";
import { parseLocationQuery } from "@/lib/config/query-coords";
import { getRequestWaitUntil } from "@/services/application/server-cache";
import { loadCachedClimate, weatherCacheControl } from "@/services/application/weather-loaders";

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return Response.json(
      { error: coords.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { searchParams } = new URL(request.url);
  const rawStation = searchParams.get("station");
  let stationId: string | undefined;
  if (rawStation !== null && rawStation.trim() !== "") {
    const parsed = icaoStationSchema.safeParse(rawStation.trim().toUpperCase());
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid station ID parameter." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    stationId = parsed.data;
  }

  const cached = await loadCachedClimate(
    {
      lat: coords.lat,
      lon: coords.lon,
      timezone: coords.timezone,
      stationId,
    },
    getRequestWaitUntil(request)
  );
  if (!cached) {
    return Response.json(
      { error: "Invalid timezone identifier." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  return Response.json(cached.value, {
    headers: {
      "Cache-Control": weatherCacheControl(
        cached.value.degradedSources,
        "public, s-maxage=21600, stale-while-revalidate=43200"
      ),
      "X-Cache": cached.cacheStatus,
    },
  });
}
