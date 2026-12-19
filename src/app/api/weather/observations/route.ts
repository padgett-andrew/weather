import {
  icaoStationSchema,
  isNearMinneapolis,
  type MetroStation,
  MINNEAPOLIS_LOCATION,
} from "@/lib/config/locations";
import { parseLocationQuery } from "@/lib/config/query-coords";
import { getRequestWaitUntil } from "@/services/application/server-cache";
import {
  loadCachedObservations,
  weatherCacheControl,
} from "@/services/application/weather-loaders";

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
    return Response.json(
      { error: coords.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }
  const { lat, lon } = coords;
  let stations: readonly MetroStation[] = isNearMinneapolis(lat, lon)
    ? MINNEAPOLIS_LOCATION.stations
    : [];

  const { searchParams } = new URL(request.url);
  const rawStations = searchParams.get("stations");
  if (rawStations) {
    const customStations = parseStationsParam(rawStations, lat, lon);
    if (!customStations) {
      return Response.json(
        { error: "Invalid station IDs in stations parameter." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    stations = customStations;
  }

  const includeAlerts = searchParams.get("includeAlerts") !== "0";

  const { value: payload, cacheStatus } = await loadCachedObservations(
    { lat, lon, stations },
    Boolean(rawStations),
    getRequestWaitUntil(request),
    includeAlerts
  );

  return Response.json(payload, {
    headers: {
      "Cache-Control": weatherCacheControl(
        payload.degradedSources,
        "public, max-age=60, s-maxage=180, stale-while-revalidate=300",
        payload.spread.reportingStations > 0 || payload.alerts.length > 0
      ),
      "X-Cache": cacheStatus,
    },
  });
}
