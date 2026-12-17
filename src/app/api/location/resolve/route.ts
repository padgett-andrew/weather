import { coordinatesSchema } from "@/lib/config/locations";
import { resolveNwsLocation } from "@/providers/nws/points";
import { getRequestWaitUntil, withJsonRouteCache } from "@/services/server-cache";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = coordinatesSchema.safeParse({
    lat: searchParams.get("lat"),
    lon: searchParams.get("lon"),
  });

  if (!parsed.success) {
    return Response.json(
      { error: "Coordinates must be within US bounds (lat 18..72, lon -179..-64)." },
      { status: 400 }
    );
  }

  const rawName = searchParams.get("name");
  const rawState = searchParams.get("state");
  const name = rawName ? Array.from(rawName).slice(0, 60).join("") : undefined;
  const state = rawState ? Array.from(rawState).slice(0, 40).join("") : undefined;
  const cacheKey = `loc-resolve:${JSON.stringify([parsed.data.lat.toFixed(4), parsed.data.lon.toFixed(4), name ?? "", state ?? ""])}`;

  try {
    const { value: payload, cacheStatus } = await withJsonRouteCache(
      cacheKey,
      {
        ttlMs: 86_400_000,
        swrMs: 86_400_000,
        shouldCache: (v) => v.location.stations.length > 0,
        waitUntil: getRequestWaitUntil(request),
      },
      async () => ({
        location: await resolveNwsLocation(
          parsed.data.lat,
          parsed.data.lon,
          name,
          state
        ),
      })
    );

    return Response.json(payload, {
      headers: {
        "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=86400",
        "X-Cache": cacheStatus,
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not resolve NWS location";
    return Response.json({ error: message }, { status: 502 });
  }
}
