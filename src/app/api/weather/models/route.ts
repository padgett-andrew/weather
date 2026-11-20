import { NextResponse } from "next/server";
import { parseLocationQuery } from "@/lib/config/query-coords";
import { fetchOpenMeteoModels } from "@/providers/open-meteo/models";
import { analyzeWinterReality } from "@/services/winter-metrics";

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return NextResponse.json({ error: coords.error }, { status: 400 });
  }

  const data = await fetchOpenMeteoModels(
    coords.lat,
    coords.lon,
    coords.timezone,
    3
  );

  const winter = data.primarySeries
    ? analyzeWinterReality(
        {
          times: data.primarySeries.times,
          temp2mC: data.primarySeries.temp2mC,
          temp850C: data.primarySeries.temp850C,
          freezingLevelM: data.primarySeries.freezingLevelM,
          precipMm: data.primarySeries.precipMm,
          snowfallCm: data.primarySeries.snowfallCm,
        },
        48
      )
    : null;

  return NextResponse.json(
    {
      lat: coords.lat,
      lon: coords.lon,
      timezone: coords.timezone,
      times: data.times,
      models: data.models,
      primarySeries: data.primarySeries,
      winter,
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
