import { handleBriefingRequest } from "@/app/api/weather/interpret/route";
import { icaoStationSchema, nwsOfficeAllowlistSchema } from "@/lib/config/locations";
import { parseLocationQuery } from "@/lib/config/query-coords";
import type { WeatherWorkerEnv } from "@/services/application/request-context";

function parseOptionalStations(raw: string | null): string[] | null {
  if (!raw) return [];
  const ids = raw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 4);

  const valid: string[] = [];
  for (const id of ids) {
    const parsed = icaoStationSchema.safeParse(id);
    if (!parsed.success) return null;
    valid.push(parsed.data);
  }
  return valid;
}

export async function GET(request: Request, env?: WeatherWorkerEnv) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return Response.json(
      { error: coords.error },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { searchParams } = new URL(request.url);
  const rawOffice = searchParams.get("office")?.trim().toUpperCase();
  let office: string | undefined;
  if (rawOffice) {
    const parsedOffice = nwsOfficeAllowlistSchema.safeParse(rawOffice);
    if (!parsedOffice.success) {
      return Response.json(
        { error: "Invalid NWS office code." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    office = parsedOffice.data;
  }

  const stations = parseOptionalStations(searchParams.get("stations"));
  if (stations === null) {
    return Response.json(
      { error: "Invalid station IDs in stations parameter." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  return handleBriefingRequest(
    request,
    {
      lat: coords.lat,
      lon: coords.lon,
      office,
      timezone: searchParams.get("tz") ? coords.timezone : undefined,
      stations: stations.length > 0 ? stations : undefined,
    },
    env
  );
}
