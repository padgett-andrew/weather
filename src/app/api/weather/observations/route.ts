import { NextResponse } from "next/server";
import { MINNEAPOLIS_LOCATION } from "@/lib/config/locations";
import {
  fetchActiveAlerts,
  fetchMetroObservations,
  type ActiveAlert,
} from "@/providers/nws/client";
import { summarizeMetroSpread } from "@/services/metro-spread";

export async function GET() {
  const fetchedAt = new Date().toISOString();
  const degradedSources: string[] = [];

  const [obsRes, alertsRes] = await Promise.allSettled([
    fetchMetroObservations(MINNEAPOLIS_LOCATION.stations),
    fetchActiveAlerts(MINNEAPOLIS_LOCATION.lat, MINNEAPOLIS_LOCATION.lon),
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

  return NextResponse.json(
    {
      location: MINNEAPOLIS_LOCATION.id,
      observations,
      spread: summarizeMetroSpread(observations, "KMSP"),
      alerts,
      degradedSources,
      fetchedAt,
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=180, stale-while-revalidate=300",
      },
    }
  );
}
