import { parseLocationQuery } from "@/lib/config/query-coords";
import { fetchOpenMeteoModels } from "@/providers/open-meteo/models";
import { getRequestWaitUntil, withJsonRouteCache } from "@/services/server-cache";
import { analyzeWinterReality } from "@/services/winter-metrics";

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return Response.json({ error: coords.error }, { status: 400 });
  }

  const cacheKey = `models:${coords.lat.toFixed(4)},${coords.lon.toFixed(4)}:${coords.timezone}`;
  const { value: payload, cacheStatus } = await withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 900_000,
      swrMs: 1_800_000,
      shouldCache: (v) => v.degradedSources.length === 0,
      waitUntil: getRequestWaitUntil(request),
    },
    async () => {
      const data = await fetchOpenMeteoModels(
        coords.lat,
        coords.lon,
        coords.timezone,
        3
      );

      const winter = data.primarySeries
        ? analyzeWinterReality(
            {
              times: data.primarySeries.times,
              temp2mC: data.primarySeries.temp2mC,
              temp850C: data.primarySeries.temp850C,
              freezingLevelM: data.primarySeries.freezingLevelM,
              precipMm: data.primarySeries.precipMm,
              snowfallCm: data.primarySeries.snowfallCm,
            },
            48
          )
        : null;

      return {
        lat: coords.lat,
        lon: coords.lon,
        timezone: coords.timezone,
        times: data.times,
        models: data.models,
        primarySeries: data.primarySeries,
        winter,
        degradedSources: data.degradedSources,
        fetchedAt: data.fetchedAt,
      };
    }
  );

  return Response.json(payload, {
    headers: {
      "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800",
      "X-Cache": cacheStatus,
    },
  });
}
