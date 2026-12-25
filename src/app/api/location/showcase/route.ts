import { loadCachedActiveShowcase } from "@/services/application/secondary-weather-loaders";
import { getRequestWaitUntil } from "@/services/application/server-cache";

export async function GET(request: Request) {
  try {
    const { value, cacheStatus } = await loadCachedActiveShowcase(getRequestWaitUntil(request));
    return Response.json(value, {
      headers: {
        "Cache-Control": "public, max-age=300, s-maxage=600, stale-while-revalidate=1200",
        "X-Cache": cacheStatus,
      },
    });
  } catch {
    return Response.json(
      { error: "Active weather showcase is temporarily unavailable." },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
