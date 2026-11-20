import { NextResponse } from "next/server";
import { MINNEAPOLIS_LOCATION } from "@/lib/config/locations";
import { fetchLatestAfd } from "@/providers/nws/client";

export async function GET() {
  const fetchedAt = new Date().toISOString();
  try {
    const afd = await fetchLatestAfd(MINNEAPOLIS_LOCATION.nwsOffice);
    return NextResponse.json(
      {
        afd,
        degradedSources: [],
        fetchedAt,
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800",
        },
      }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "AFD unavailable";
    return NextResponse.json(
      {
        afd: null,
        degradedSources: [`NWS ${MINNEAPOLIS_LOCATION.nwsOffice} AFD (${message})`],
        fetchedAt,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=120, stale-while-revalidate=300",
        },
      }
    );
  }
}
