import { z } from "zod";
import { parseLocationQuery } from "@/lib/config/query-coords";
import { getRequestWaitUntil } from "@/services/application/server-cache";
import { loadCachedForecast, weatherCacheControl } from "@/services/application/weather-loaders";

const daysSchema = z.coerce.number().int().min(1).max(10);

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return Response.json(
      { error: coords.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const url = new URL(request.url);
  const rawDays = url.searchParams.get("days");
  let days = 10;
  if (rawDays !== null) {
    const parsedDays = daysSchema.safeParse(rawDays);
    if (!parsedDays.success) {
      return Response.json(
        { error: "Invalid days parameter (expected integer 1-10)." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    days = parsedDays.data;
  }

  const { value: payload, cacheStatus } = await loadCachedForecast(
    coords,
    days,
    getRequestWaitUntil(request)
  );

  return Response.json(payload, {
    headers: {
      "Cache-Control": weatherCacheControl(
        payload.degradedSources,
        "public, max-age=180, s-maxage=900, stale-while-revalidate=1800",
        payload.daily.length > 0 || payload.hourly.length > 0
      ),
      "X-Cache": cacheStatus,
    },
  });
}
