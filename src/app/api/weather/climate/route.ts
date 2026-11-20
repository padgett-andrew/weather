import { NextResponse } from "next/server";
import { fetchMinneapolisDailyClimate } from "@/providers/acis/client";

export async function GET() {
  const result = await fetchMinneapolisDailyClimate();

  return NextResponse.json(result, {
    headers: {
      "Cache-Control": "public, s-maxage=21600, stale-while-revalidate=43200",
    },
  });
}
