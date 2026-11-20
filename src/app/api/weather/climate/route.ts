import { NextResponse } from "next/server";
import { icaoStationSchema } from "@/lib/config/locations";
import { parseLocationQuery } from "@/lib/config/query-coords";
import { fetchDailyClimateForLocation } from "@/providers/acis/client";

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return NextResponse.json({ error: coords.error }, { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const rawStation = searchParams.get("station");
  let stationId: string | undefined;
  if (rawStation) {
    const parsed = icaoStationSchema.safeParse(rawStation.trim().toUpperCase());
    if (parsed.success) stationId = parsed.data;
  }

  const result = await fetchDailyClimateForLocation({
    lat: coords.lat,
    lon: coords.lon,
    timezone: coords.timezone,
    stationId,
  });

  return NextResponse.json(result, {
    headers: {
      "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=43200",
    },
  });
}
