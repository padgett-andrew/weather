import { icaoStationSchema, type MetroStation, MINNEAPOLIS_LOCATION } from "@/lib/config/locations";
import { parseLocationQuery } from "@/lib/config/query-coords";
import { getRequestWaitUntil, withJsonRouteCache } from "@/services/application/server-cache";
import { fetchObservationsPayload } from "@/services/application/weather-loaders";

function parseStationsParam(raw: string | null, lat: number, lon: number): MetroStation[] | null {
  if (!raw) return null;
  const ids = raw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 4);

  if (ids.length === 0) return null;
  const valid: MetroStation[] = [];
  for (let i = 0; i < ids.length; i++) {
    const parsed = icaoStationSchema.safeParse(ids[i]);
    if (!parsed.success) return null;
    valid.push({
      id: parsed.data,
      name: parsed.data,
      role: i === 0 ? "primary" : "reliever",
      lat,
      lon,
    });
  }
  return valid;
}

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return Response.json({ error: coords.error }, { status: 400 });
  }
  const { lat, lon } = coords;
  const isNearMinneapolis =
    Math.abs(lat - MINNEAPOLIS_LOCATION.lat) < 0.05 &&
    Math.abs(lon - MINNEAPOLIS_LOCATION.lon) < 0.05;
  let stations: readonly MetroStation[] = isNearMinneapolis ? MINNEAPOLIS_LOCATION.stations : [];

  const { searchParams } = new URL(request.url);
  const rawStations = searchParams.get("stations");
  if (rawStations) {
    const customStations = parseStationsParam(rawStations, lat, lon);
    if (!customStations) {
      return Response.json(
        { error: "Invalid station IDs in stations parameter." },
        { status: 400 }
      );
    }
    stations = customStations;
  }

  const primaryStationId = stations[0]?.id ?? "";
  const stationKey = stations.length > 0 ? stations.map((s) => s.id).join(",") : "none";
  const cacheKey = `obs:${lat.toFixed(4)},${lon.toFixed(4)}:${rawStations ? "custom" : "default"}:${stationKey}`;

  const { value: payload, cacheStatus } = await withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 180_000,
      swrMs: 300_000,
      shouldCache: (v) => v.degradedSources.length === 0,
      waitUntil: getRequestWaitUntil(request),
    },
    () => fetchObservationsPayload(lat, lon, stations, primaryStationId)
  );

  return Response.json(payload, {
    headers: {
      "Cache-Control": "public, s-maxage=180, stale-while-revalidate=300",
      "X-Cache": cacheStatus,
    },
  });
}
