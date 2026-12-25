import { coordinatesSchema } from "@/lib/config/locations";
import type { PreviewCoordInput } from "@/providers/open-meteo/previews";
import { loadCachedLocationPreviews } from "@/services/application/secondary-weather-loaders";
import { getRequestWaitUntil } from "@/services/application/server-cache";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const MAX_PREVIEW_POINTS = 12;

function parseCoordsParam(raw: string | null): PreviewCoordInput[] | null {
  if (!raw) return null;
  const parts = raw
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_PREVIEW_POINTS);
  if (parts.length === 0) return null;

  const targets: PreviewCoordInput[] = [];
  for (const part of parts) {
    const colonIdx = part.lastIndexOf(":");
    const id = colonIdx > 0 ? part.slice(0, colonIdx).slice(0, 120) : part.slice(0, 120);
    const coordStr = colonIdx > 0 ? part.slice(colonIdx + 1) : part;
    const [latStr, lonStr] = coordStr.split(",");
    const parsed = coordinatesSchema.safeParse({ lat: latStr, lon: lonStr });
    if (!parsed.success) return null;
    targets.push({ id, lat: parsed.data.lat, lon: parsed.data.lon });
  }
  return targets;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const targets = parseCoordsParam(searchParams.get("coords"));
  if (!targets) {
    return Response.json(
      { error: "Provide 1–12 valid id:lat,lon coordinate pairs." },
      { status: 400, headers: NO_STORE }
    );
  }

  try {
    const { value, cacheStatus } = await loadCachedLocationPreviews(
      targets,
      getRequestWaitUntil(request)
    );
    return Response.json(value, {
      headers: {
        "Cache-Control": "public, max-age=180, s-maxage=300, stale-while-revalidate=600",
        "X-Cache": cacheStatus,
      },
    });
  } catch {
    return Response.json(
      { error: "Location previews are temporarily unavailable." },
      { status: 502, headers: NO_STORE }
    );
  }
}
