import { NextResponse } from "next/server";
import {
  MINNEAPOLIS_LOCATION,
  icaoStationSchema,
  type MetroStation,
} from "@/lib/config/locations";
import { parseLocationQuery } from "@/lib/config/query-coords";
import {
  fetchActiveAlerts,
  fetchMetroObservations,
  type ActiveAlert,
} from "@/providers/nws/client";
import { summarizeMetroSpread } from "@/services/metro-spread";
import { withJsonRouteCache } from "@/services/server-cache";

function parseStationsParam(
  raw: string | null,
  lat: number,
  lon: number
): MetroStation[] | null {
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
    return NextResponse.json({ error: coords.error }, { status: 400 });
  }
  const lat = coords.lat;
  const lon = coords.lon;
  let stations: readonly MetroStation[] = MINNEAPOLIS_LOCATION.stations;

  const { searchParams } = new URL(request.url);
  const rawStations = searchParams.get("stations");
  if (rawStations) {
    const customStations = parseStationsParam(rawStations, lat, lon);
    if (!customStations) {
      return NextResponse.json(
        { error: "Invalid station IDs in stations parameter." },
        { status: 400 }
      );
    }
    stations = customStations;
  }

  const primaryStationId = stations[0]?.id ?? "KMSP";
  const cacheKey = `obs:${lat.toFixed(4)},${lon.toFixed(4)}:${rawStations ? "custom" : "default"}:${stations.map((s) => s.id).join(",")}`;

  const { value: payload, cacheStatus } = await withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 180_000,
      swrMs: 300_000,
      shouldCache: (v) => v.degradedSources.length === 0,
    },
    async () => {
      const fetchedAt = new Date().toISOString();
      const degradedSources: string[] = [];

      const [obsRes, alertsRes] = await Promise.allSettled([
        fetchMetroObservations(stations),
        fetchActiveAlerts(lat, lon),
      ]);

      const observations =
        obsRes.status === "fulfilled" ? obsRes.value.observations : [];
      if (obsRes.status === "fulfilled") {
        degradedSources.push(...obsRes.value.degradedSources);
      } else {
        degradedSources.push("NWS Metro Observations (unavailable)");
      }

      let alerts: ActiveAlert[] = [];
      if (alertsRes.status === "fulfilled") {
        alerts = alertsRes.value;
      } else {
        degradedSources.push(
          `NWS Active Alerts (${alertsRes.reason instanceof Error ? alertsRes.reason.message : "unavailable"})`
        );
      }

      return {
        location: `${lat.toFixed(4)},${lon.toFixed(4)}`,
        observations,
        spread: summarizeMetroSpread(observations, primaryStationId),
        alerts,
        degradedSources,
        fetchedAt,
      };
    }
  );

  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "public, s-maxage=180, stale-while-revalidate=300",
      "X-Cache": cacheStatus,
    },
  });
}
