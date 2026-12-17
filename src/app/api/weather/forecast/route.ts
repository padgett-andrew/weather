import { z } from "zod";
import { parseLocationQuery } from "@/lib/config/query-coords";
import { fetchOpenMeteoForecast } from "@/providers/open-meteo/forecast";
import { getRequestWaitUntil, withJsonRouteCache } from "@/services/server-cache";

const daysSchema = z.coerce.number().int().min(1).max(10);

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return Response.json({ error: coords.error }, { status: 400 });
  }

  const url = new URL(request.url);
  const rawDays = url.searchParams.get("days");
  let days = 10;
  if (rawDays !== null) {
    const parsedDays = daysSchema.safeParse(rawDays);
    if (!parsedDays.success) {
      return Response.json(
        { error: "Invalid days parameter (expected integer 1-10)." },
        { status: 400 }
      );
    }
    days = parsedDays.data;
  }

  const cacheKey = `forecast:${coords.lat.toFixed(4)},${coords.lon.toFixed(4)}:${coords.timezone}:${days}`;
  const { value: payload, cacheStatus } = await withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 900_000,
      swrMs: 1_800_000,
      shouldCache: (v) => v.degradedSources.length === 0,
      waitUntil: getRequestWaitUntil(request),
    },
    async () => {
      const data = await fetchOpenMeteoForecast(
        coords.lat,
        coords.lon,
        coords.timezone,
        days
      );

      return {
        lat: coords.lat,
        lon: coords.lon,
        timezone: data.timezone,
        sourceModel: data.sourceModel,
        daily: data.daily,
        hourly: data.hourly,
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
