import { NextResponse } from "next/server";
import { parseLocationQuery } from "@/lib/config/query-coords";
import { fetchIemConvectiveContext } from "@/providers/iem/client";

export async function GET(request: Request) {
  const coords = parseLocationQuery(request.url);
  if (!coords.ok) {
    return NextResponse.json({ error: coords.error }, { status: 400 });
  }

  const convective = await fetchIemConvectiveContext(coords.lat, coords.lon);

  return NextResponse.json(
    {
      lat: coords.lat,
      lon: coords.lon,
      ...convective,
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
      },
    }
  );
}
