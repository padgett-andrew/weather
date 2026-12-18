import { MINNEAPOLIS_LOCATION, nwsOfficeSchema } from "@/lib/config/locations";
import { fetchLatestAfd } from "@/providers/nws/client";
import { getRequestWaitUntil, withJsonRouteCache } from "@/services/application/server-cache";

export async function GET(request: Request) {
  let office = MINNEAPOLIS_LOCATION.nwsOffice;

  const { searchParams } = new URL(request.url);
  const rawOffice = searchParams.get("office");
  if (rawOffice) {
    const parsed = nwsOfficeSchema.safeParse(rawOffice.trim().toUpperCase());
    if (!parsed.success) {
      return Response.json(
        { error: "Invalid NWS office code (expected 3 uppercase letters)." },
        { status: 400 }
      );
    }
    office = parsed.data;
  }

  try {
    const { value: payload, cacheStatus } = await withJsonRouteCache(
      `afd:${office}`,
      {
        ttlMs: 900_000,
        swrMs: 1_800_000,
        shouldCache: (v) => v.afd !== null && v.degradedSources.length === 0,
        waitUntil: getRequestWaitUntil(request),
      },
      async () => {
        const afd = await fetchLatestAfd(office);
        return {
          afd,
          degradedSources: [] as string[],
          fetchedAt: new Date().toISOString(),
        };
      }
    );

    return Response.json(payload, {
      headers: {
        "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800",
        "X-Cache": cacheStatus,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "AFD unavailable";
    return Response.json(
      {
        afd: null,
        degradedSources: [`NWS ${office} AFD (${message})`],
        fetchedAt: new Date().toISOString(),
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=120, stale-while-revalidate=300",
          "X-Cache": "BYPASS",
        },
      }
    );
  }
}
