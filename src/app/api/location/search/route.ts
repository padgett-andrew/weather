import { NextResponse } from "next/server";
import { z } from "zod";
import { searchUsLocations } from "@/providers/open-meteo/geocoding";

const querySchema = z.string().trim().min(2).max(80);

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse(searchParams.get("q") ?? "");
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Query must be 2–80 characters." },
      { status: 400 }
    );
  }

  try {
    const results = await searchUsLocations(parsed.data);
    return NextResponse.json(
      { results },
      {
        headers: {
          "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
        },
      }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Geocoding failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
