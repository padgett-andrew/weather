import { parseLocationQuery } from "@/lib/config/query-coords";
import { loadCachedWinterMap } from "@/services/application/secondary-weather-loaders";
import { getRequestWaitUntil } from "@/services/application/server-cache";
import { weatherCacheControl } from "@/services/application/weather-loaders";

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return Response.json(
      { error: coords.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { value: payload, cacheStatus } = await loadCachedWinterMap(
    coords,
    getRequestWaitUntil(request)
  );

  const hasUsableData =
    payload.pwpfBands.length > 0 ||
    payload.wsoBands.length > 0 ||
    payload.chartPrecip.length > 0 ||
    payload.regionalGrid.length > 0;

  return Response.json(payload, {
    headers: {
      "Cache-Control": weatherCacheControl(
        payload.degradedSources,
        "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600",
        hasUsableData
      ),
      "X-Cache": cacheStatus,
    },
  });
}
