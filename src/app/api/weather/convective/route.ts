import { parseLocationQuery } from "@/lib/config/query-coords";
import { fetchIemConvectiveContext } from "@/providers/iem/client";
import { getRequestWaitUntil, withJsonRouteCache } from "@/services/application/server-cache";

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return Response.json({ error: coords.error }, { status: 400 });
  }

  const cacheKey = `convective:${coords.lat.toFixed(4)},${coords.lon.toFixed(4)}`;
  const { value: payload, cacheStatus } = await withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 300_000,
      swrMs: 600_000,
      shouldCache: (v) => v.degradedSources.length === 0,
      waitUntil: getRequestWaitUntil(request),
    },
    async () => {
      const convective = await fetchIemConvectiveContext(coords.lat, coords.lon);
      return {
        lat: coords.lat,
        lon: coords.lon,
        ...convective,
      };
    }
  );

  return Response.json(payload, {
    headers: {
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
      "X-Cache": cacheStatus,
    },
  });
}
