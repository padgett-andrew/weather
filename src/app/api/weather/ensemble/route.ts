import { NextResponse } from "next/server";
import { parseLocationQuery } from "@/lib/config/query-coords";
import { fetchOpenMeteoEnsembles } from "@/providers/open-meteo/ensemble";
import {
  computeHourlyEnsemble,
  summarizeEnsembleWindow,
} from "@/services/ensemble-stats";

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return NextResponse.json({ error: coords.error }, { status: 400 });
  }

  const raw = await fetchOpenMeteoEnsembles(
    coords.lat,
    coords.lon,
    coords.timezone,
    4
  );

  const hourly = computeHourlyEnsemble(raw.times.slice(0, 72), raw.members);
  const windows = {
    h24: summarizeEnsembleWindow(raw.members, 24),
    h48: summarizeEnsembleWindow(raw.members, 48),
    h72: summarizeEnsembleWindow(raw.members, 72),
  };

  return NextResponse.json(
    {
      lat: coords.lat,
      lon: coords.lon,
      timezone: coords.timezone,
      totalMembers: raw.members.length,
      modelCounts: raw.modelCounts,
      windows,
      hourly,
      degradedSources: raw.degradedSources,
      fetchedAt: raw.fetchedAt,
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800",
      },
    }
  );
}
