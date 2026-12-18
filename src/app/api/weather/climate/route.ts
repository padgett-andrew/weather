import { icaoStationSchema } from "@/lib/config/locations";
import { parseLocationQuery } from "@/lib/config/query-coords";
import {
  fetchDailyClimateForLocation,
  getLocalDateForTimezone,
} from "@/providers/acis/client";
import { getRequestWaitUntil, withJsonRouteCache } from "@/services/server-cache";

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return Response.json({ error: coords.error }, { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const rawStation = searchParams.get("station");
  let stationId: string | undefined;
  if (rawStation) {
    const parsed = icaoStationSchema.safeParse(rawStation.trim().toUpperCase());
    if (parsed.success) stationId = parsed.data;
  }

  let localIsoDate: string;
  try {
    localIsoDate = getLocalDateForTimezone(coords.timezone).isoDate;
  } catch {
    return Response.json(
      { error: "Invalid timezone identifier." },
      { status: 400 }
    );
  }

  const cacheKey = `climate:${coords.lat.toFixed(4)},${coords.lon.toFixed(4)}:${coords.timezone}:${localIsoDate}:${stationId ?? "auto"}`;
  const { value: result, cacheStatus } = await withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 21_600_000,
      swrMs: 43_200_000,
      shouldCache: (v) => v.degradedSources.length === 0,
      waitUntil: getRequestWaitUntil(request),
    },
    () =>
      fetchDailyClimateForLocation({
        lat: coords.lat,
        lon: coords.lon,
        timezone: coords.timezone,
        stationId,
      })
  );

  return Response.json(result, {
    headers: {
      "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=43200",
      "X-Cache": cacheStatus,
    },
  });
}
