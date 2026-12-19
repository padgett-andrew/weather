import { z } from "zod";
import { searchUsLocations } from "@/providers/open-meteo/geocoding";
import { getRequestWaitUntil, withJsonRouteCache } from "@/services/application/server-cache";

const querySchema = z.string().trim().min(2).max(80);

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse(searchParams.get("q") ?? "");
  if (!parsed.success) {
    return Response.json(
      { error: "Query must be 2–80 characters." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const { value: payload, cacheStatus } = await withJsonRouteCache(
      `loc-search:${parsed.data.toLowerCase()}`,
      {
        ttlMs: 3_600_000,
        swrMs: 86_400_000,
        waitUntil: getRequestWaitUntil(request),
      },
      async () => ({
        results: await searchUsLocations(parsed.data),
      })
    );

    return Response.json(payload, {
      headers: {
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
        "X-Cache": cacheStatus,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Geocoding failed";
    return Response.json({ error: message }, { status: 502 });
  }
}
