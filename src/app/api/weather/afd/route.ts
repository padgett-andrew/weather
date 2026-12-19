import { MINNEAPOLIS_LOCATION, nwsOfficeAllowlistSchema } from "@/lib/config/locations";
import { loadCachedAfd } from "@/services/application/secondary-weather-loaders";
import { getRequestWaitUntil } from "@/services/application/server-cache";
import { weatherCacheControl } from "@/services/application/weather-loaders";

export async function GET(request: Request) {
  let office = MINNEAPOLIS_LOCATION.nwsOffice;

  const { searchParams } = new URL(request.url);
  const rawOffice = searchParams.get("office");
  if (rawOffice) {
    const parsed = nwsOfficeAllowlistSchema.safeParse(rawOffice.trim().toUpperCase());
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid NWS office code." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    office = parsed.data;
  }

  const { value: payload, cacheStatus } = await loadCachedAfd(office, getRequestWaitUntil(request));

  return Response.json(payload, {
    headers: {
      "Cache-Control": weatherCacheControl(
        payload.degradedSources,
        "public, max-age=300, s-maxage=900, stale-while-revalidate=1800",
        payload.afd !== null
      ),
      "X-Cache": cacheStatus,
    },
  });
}
