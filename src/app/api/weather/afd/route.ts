import { NextResponse } from "next/server";
import { MINNEAPOLIS_LOCATION, nwsOfficeSchema } from "@/lib/config/locations";
import { fetchLatestAfd } from "@/providers/nws/client";

export async function GET(request: Request) {
  const fetchedAt = new Date().toISOString();
  let office = MINNEAPOLIS_LOCATION.nwsOffice;

  const { searchParams } = new URL(request.url);
  const rawOffice = searchParams.get("office");
  if (rawOffice) {
    const parsed = nwsOfficeSchema.safeParse(rawOffice.trim().toUpperCase());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid NWS office code (expected 3 uppercase letters)." },
        { status: 400 }
      );
    }
    office = parsed.data;
  }

  try {
    const afd = await fetchLatestAfd(office);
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
        degradedSources: [`NWS ${office} AFD (${message})`],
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
