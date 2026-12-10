import { NextResponse } from "next/server";
import { MINNEAPOLIS_LOCATION } from "@/lib/config/locations";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    {
      status: "ok",
      location: MINNEAPOLIS_LOCATION.id,
      nwsOffice: MINNEAPOLIS_LOCATION.nwsOffice,
      nexradSite: MINNEAPOLIS_LOCATION.nexradSite,
      stations: MINNEAPOLIS_LOCATION.stations.map((s) => s.id),
      fetchedAt: new Date().toISOString(),
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
