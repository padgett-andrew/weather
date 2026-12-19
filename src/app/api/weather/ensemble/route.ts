import { parseLocationQuery } from "@/lib/config/query-coords";
import { getRequestWaitUntil } from "@/services/application/server-cache";
import { loadCachedEnsemble, weatherCacheControl } from "@/services/application/weather-loaders";

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return Response.json(
      { error: coords.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { value: payload, cacheStatus } = await loadCachedEnsemble(
    coords,
    getRequestWaitUntil(request)
  );

  return Response.json(payload, {
    headers: {
      "Cache-Control": weatherCacheControl(
        payload.degradedSources,
        "public, max-age=300, s-maxage=900, stale-while-revalidate=1800",
        payload.totalMembers > 0
      ),
      "X-Cache": cacheStatus,
    },
  });
}
