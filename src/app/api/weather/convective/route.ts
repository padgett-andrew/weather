import { parseLocationQuery } from "@/lib/config/query-coords";
import { getRequestWaitUntil } from "@/services/application/server-cache";
import { loadCachedConvective, weatherCacheControl } from "@/services/application/weather-loaders";

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return Response.json(
      { error: coords.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { value: payload, cacheStatus } = await loadCachedConvective(
    { lat: coords.lat, lon: coords.lon },
    getRequestWaitUntil(request)
  );

  return Response.json(payload, {
    headers: {
      "Cache-Control": weatherCacheControl(
        payload.degradedSources,
        "public, s-maxage=300, stale-while-revalidate=600"
      ),
      "X-Cache": cacheStatus,
    },
  });
}
