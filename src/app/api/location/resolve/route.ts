import { NextResponse } from "next/server";
import { coordinatesSchema } from "@/lib/config/locations";
import { resolveNwsLocation } from "@/providers/nws/points";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = coordinatesSchema.safeParse({
    lat: searchParams.get("lat"),
    lon: searchParams.get("lon"),
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Coordinates must be within US bounds (lat 18..72, lon -179..-64)." },
      { status: 400 }
    );
  }

  const name = searchParams.get("name")?.slice(0, 60) || undefined;
  const state = searchParams.get("state")?.slice(0, 40) || undefined;

  try {
    const location = await resolveNwsLocation(
      parsed.data.lat,
      parsed.data.lon,
      name,
      state
    );
    return NextResponse.json(
      { location },
      {
        headers: {
          "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=86400",
        },
      }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not resolve NWS location";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
