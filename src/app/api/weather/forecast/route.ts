import { NextResponse } from "next/server";
import { z } from "zod";
import { parseLocationQuery } from "@/lib/config/query-coords";
import { fetchOpenMeteoForecast } from "@/providers/open-meteo/forecast";

const daysSchema = z.coerce.number().int().min(1).max(10);

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return NextResponse.json({ error: coords.error }, { status: 400 });
  }

  const url = new URL(request.url);
  const rawDays = url.searchParams.get("days");
  let days = 10;
  if (rawDays !== null) {
    const parsedDays = daysSchema.safeParse(rawDays);
    if (!parsedDays.success) {
      return NextResponse.json(
        { error: "Invalid days parameter (expected integer 1-10)." },
        { status: 400 }
      );
    }
    days = parsedDays.data;
  }

  const data = await fetchOpenMeteoForecast(
    coords.lat,
    coords.lon,
    coords.timezone,
    days
  );

  return NextResponse.json(
    {
      lat: coords.lat,
      lon: coords.lon,
      timezone: data.timezone,
      sourceModel: data.sourceModel,
      daily: data.daily,
      hourly: data.hourly,
      degradedSources: data.degradedSources,
      fetchedAt: data.fetchedAt,
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800",
      },
    }
  );
}
