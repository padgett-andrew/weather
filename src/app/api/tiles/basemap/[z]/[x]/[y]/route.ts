import { NextResponse } from "next/server";
import { z } from "zod";

const SUBDOMAINS = ["a", "b", "c", "d"] as const;

const tileParamsSchema = z.object({
  z: z.coerce.number().int().min(0).max(15),
  x: z.coerce.number().int().min(0),
  y: z.coerce.number().int().min(0),
});

const retinaSchema = z.enum(["", "@2x"]);

export async function GET(
  request: Request,
  context: { params: Promise<{ z: string; x: string; y: string }> }
) {
  const rawParams = await context.params;
  const parsed = tileParamsSchema.safeParse(rawParams);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid tile coordinates" }, { status: 400 });
  }

  const { z: zoom, x, y } = parsed.data;
  const maxIndex = (1 << zoom) - 1;
  if (x > maxIndex || y > maxIndex) {
    return NextResponse.json({ error: "Tile coordinate out of bounds" }, { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const retinaParsed = retinaSchema.safeParse(searchParams.get("r") ?? "");
  if (!retinaParsed.success) {
    return NextResponse.json({ error: "Invalid retina parameter" }, { status: 400 });
  }

  const subdomain = SUBDOMAINS[(x + y) % SUBDOMAINS.length];
  const upstreamUrl = new URL(
    `https://${subdomain}.basemaps.cartocdn.com/dark_all/${zoom}/${x}/${y}${retinaParsed.data}.png`
  );

  const apiKey = process.env.CARTO_API_KEY?.trim();
  if (apiKey) {
    upstreamUrl.searchParams.set("key", apiKey);
  }

  const upstreamHeaders: Record<string, string> = { Accept: "image/png" };
  const referer = request.headers.get("referer");
  if (referer) {
    upstreamHeaders.Referer = referer;
  }

  try {
    const upstreamRes = await fetch(upstreamUrl.toString(), {
      signal: AbortSignal.timeout(7000),
      headers: upstreamHeaders,
    });

    if (!upstreamRes.ok) {
      return NextResponse.json(
        { error: `Basemap upstream HTTP ${upstreamRes.status}` },
        { status: 502 }
      );
    }

    const bytes = await upstreamRes.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": upstreamRes.headers.get("Content-Type") || "image/png",
        "Cache-Control": apiKey
          ? "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400"
          : "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Basemap tile upstream unavailable" },
      { status: 502 }
    );
  }
}
