import { NextResponse } from "next/server";
import { parseLocationQuery } from "@/lib/config/query-coords";
import { fetchOpenMeteoEnsembles } from "@/providers/open-meteo/ensemble";
import {
  computeHourlyEnsemble,
  summarizeEnsembleWindow,
} from "@/services/ensemble-stats";
import { withJsonRouteCache } from "@/services/server-cache";

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return NextResponse.json({ error: coords.error }, { status: 400 });
  }

  const cacheKey = `ensemble:${coords.lat.toFixed(4)},${coords.lon.toFixed(4)}:${coords.timezone}`;
  const { value: payload, cacheStatus } = await withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 900_000,
      swrMs: 1_800_000,
      shouldCache: (v) => v.degradedSources.length === 0,
    },
    async () => {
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

      return {
        lat: coords.lat,
        lon: coords.lon,
        timezone: coords.timezone,
        totalMembers: raw.members.length,
        modelCounts: raw.modelCounts,
        windows,
        hourly,
        degradedSources: raw.degradedSources,
        fetchedAt: raw.fetchedAt,
      };
    }
  );

  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800",
      "X-Cache": cacheStatus,
    },
  });
}
