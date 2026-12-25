import { z } from "zod";
import { searchLocations } from "@/providers/open-meteo/geocoding";
import { getRequestWaitUntil, withJsonRouteCache } from "@/services/application/server-cache";

const querySchema = z.string().trim().min(2).max(80);
const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse(searchParams.get("q") ?? "");
  if (!parsed.success) {
    return Response.json(
      { error: "Query must be 2–80 characters." },
      { status: 400, headers: NO_STORE }
    );
  }

  try {
    const { value: payload, cacheStatus } = await withJsonRouteCache(
      `loc-search:v2:${parsed.data.toLowerCase()}`,
      {
        ttlMs: 3_600_000,
        swrMs: 86_400_000,
        waitUntil: getRequestWaitUntil(request),
      },
      async () => ({
        results: await searchLocations(parsed.data),
      })
    );

    return Response.json(payload, {
      headers: {
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
        "X-Cache": cacheStatus,
      },
    });
  } catch {
    return Response.json(
      { error: "Location search is temporarily unavailable." },
      { status: 502, headers: NO_STORE }
    );
  }
}
