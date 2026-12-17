import { parseLocationQuery } from "@/lib/config/query-coords";
import { fetchOpenMeteoEnsembles } from "@/providers/open-meteo/ensemble";
import {
  computeHourlyEnsemble,
  sliceEnsembleMembers,
  summarizeEnsembleWindow,
} from "@/services/ensemble-stats";
import { getRequestWaitUntil, withJsonRouteCache } from "@/services/server-cache";
import { findCurrentHourIndex } from "@/services/time-window";

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return Response.json({ error: coords.error }, { status: 400 });
  }

  const cacheKey = `ensemble:${coords.lat.toFixed(4)},${coords.lon.toFixed(4)}:${coords.timezone}`;
  const { value: payload, cacheStatus } = await withJsonRouteCache(
    cacheKey,
    {
      ttlMs: 900_000,
      swrMs: 1_800_000,
      shouldCache: (v) => v.degradedSources.length === 0,
      waitUntil: getRequestWaitUntil(request),
    },
    async () => {
      const raw = await fetchOpenMeteoEnsembles(
        coords.lat,
        coords.lon,
        coords.timezone,
        4
      );

      const startIdx = findCurrentHourIndex(raw.times, {
        timezone: coords.timezone,
      });
      const forwardTimes = raw.times.slice(startIdx, startIdx + 72);
      const forwardMembers = sliceEnsembleMembers(raw.members, startIdx, 72);

      const hourly = computeHourlyEnsemble(forwardTimes, forwardMembers);
      const windows = {
        h24: summarizeEnsembleWindow(forwardMembers, 24),
        h48: summarizeEnsembleWindow(forwardMembers, 48),
        h72: summarizeEnsembleWindow(forwardMembers, 72),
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

  return Response.json(payload, {
    headers: {
      "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800",
      "X-Cache": cacheStatus,
    },
  });
}
