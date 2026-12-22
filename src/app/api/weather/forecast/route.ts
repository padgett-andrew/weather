import { z } from "zod";
import { nwsOfficeAllowlistSchema } from "@/lib/config/locations";
import { parseLocationQuery } from "@/lib/config/query-coords";
import { getRequestWaitUntil } from "@/services/application/server-cache";
import { loadCachedForecast, weatherCacheControl } from "@/services/application/weather-loaders";

const daysSchema = z.coerce.number().int().min(1).max(10);
const gridCoordSchema = z
  .string()
  .regex(/^\d{1,3}$/)
  .transform(Number)
  .pipe(z.number().int().min(0).max(500));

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

  const rawOffice = url.searchParams.get("office");
  const rawGridX = url.searchParams.get("gridX");
  const rawGridY = url.searchParams.get("gridY");
  let nwsOffice: string | undefined;
  let nwsGridX: number | undefined;
  let nwsGridY: number | undefined;
  if (rawOffice !== null || rawGridX !== null || rawGridY !== null) {
    if (rawOffice === null || rawGridX === null || rawGridY === null) {
      return Response.json(
        { error: "Invalid NWS gridpoint parameters (expected valid office, gridX, gridY)." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    const o = nwsOfficeAllowlistSchema.safeParse(rawOffice.trim().toUpperCase());
    const gx = gridCoordSchema.safeParse(rawGridX.trim());
    const gy = gridCoordSchema.safeParse(rawGridY.trim());
    if (!o.success || !gx.success || !gy.success) {
      return Response.json(
        { error: "Invalid NWS gridpoint parameters (expected valid office, gridX, gridY)." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    nwsOffice = o.data;
    nwsGridX = gx.data;
    nwsGridY = gy.data;
  }

  const { value: payload, cacheStatus } = await loadCachedForecast(
    { ...coords, nwsOffice, nwsGridX, nwsGridY },
    days,
    getRequestWaitUntil(request)
  );

  const healthyCacheControl =
    payload.sourceModel === "NWS Forecast"
      ? "public, max-age=60, s-maxage=120, stale-while-revalidate=180"
      : "public, max-age=180, s-maxage=900, stale-while-revalidate=1800";

  return Response.json(payload, {
    headers: {
      "Cache-Control": weatherCacheControl(
        payload.degradedSources,
        healthyCacheControl,
        payload.daily.length > 0 || payload.hourly.length > 0
      ),
      "X-Cache": cacheStatus,
    },
  });
}
