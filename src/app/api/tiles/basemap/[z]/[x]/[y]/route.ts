import { z } from "zod";
import { getRequestWaitUntil, tileCache } from "@/services/server-cache";

const SUBDOMAINS = ["a", "b", "c", "d"] as const;

const tileParamsSchema = z.object({
  z: z.coerce.number().int().min(0).max(15),
  x: z.coerce.number().int().min(0),
  y: z.coerce.number().int().min(0),
});

const retinaSchema = z.enum(["", "@2x"]);
const styleSchema = z.enum(["dark", "light"]);

const CARTO_STYLES: Record<z.infer<typeof styleSchema>, string> = {
  dark: "dark_all",
  light: "light_all",
};

class UpstreamTileStatusError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Basemap upstream HTTP ${status}`);
    this.status = status;
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ z: string; x: string; y: string }> }
) {
  const rawParams = await context.params;
  const parsed = tileParamsSchema.safeParse(rawParams);
  if (!parsed.success) {
    return Response.json({ error: "Invalid tile coordinates" }, { status: 400 });
  }

  const { z: zoom, x, y } = parsed.data;
  const maxIndex = (1 << zoom) - 1;
  if (x > maxIndex || y > maxIndex) {
    return Response.json({ error: "Tile coordinate out of bounds" }, { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const retinaParsed = retinaSchema.safeParse(searchParams.get("r") ?? "");
  if (!retinaParsed.success) {
    return Response.json({ error: "Invalid retina parameter" }, { status: 400 });
  }

  const styleParsed = styleSchema.safeParse(searchParams.get("style") ?? "dark");
  if (!styleParsed.success) {
    return Response.json({ error: "Invalid style parameter" }, { status: 400 });
  }

  const style = styleParsed.data;
  const cartoStyle = CARTO_STYLES[style];
  const subdomain = SUBDOMAINS[(x + y) % SUBDOMAINS.length];
  const upstreamUrl = new URL(
    `https://${subdomain}.basemaps.cartocdn.com/${cartoStyle}/${zoom}/${x}/${y}${retinaParsed.data}.png`
  );

  const apiKey = process.env.CARTO_API_KEY?.trim();
  const hasKey = Boolean(apiKey);
  if (apiKey) {
    upstreamUrl.searchParams.set("key", apiKey);
  }

  const upstreamHeaders: Record<string, string> = { Accept: "image/png" };
  const referer = request.headers.get("referer");
  if (referer) {
    upstreamHeaders.Referer = referer;
  }

  const cacheKey = `${style}/${zoom}/${x}/${y}/${retinaParsed.data}/${hasKey ? "1" : "0"}`;

  try {
    const { value: tile, cacheStatus } = await tileCache.getOrFetch(
      cacheKey,
      {
        ttlMs: 86_400_000,
        swrMs: 86_400_000,
        waitUntil: getRequestWaitUntil(request),
      },
      async () => {
        const upstreamRes = await fetch(upstreamUrl.toString(), {
          signal: AbortSignal.timeout(7000),
          headers: upstreamHeaders,
        });

        if (!upstreamRes.ok) {
          throw new UpstreamTileStatusError(upstreamRes.status);
        }

        const bytes = new Uint8Array(await upstreamRes.arrayBuffer());
        return {
          bytes,
          contentType: upstreamRes.headers.get("Content-Type") || "image/png",
        };
      }
    );

    return new Response(new Uint8Array(tile.bytes), {
      status: 200,
      headers: {
        "Content-Type": tile.contentType,
        "Cache-Control": hasKey
          ? "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400"
          : "public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400",
        "X-Cache": cacheStatus,
      },
    });
  } catch (err) {
    if (err instanceof UpstreamTileStatusError) {
      return Response.json({ error: err.message }, { status: 502 });
    }
    return Response.json(
      { error: "Basemap tile upstream unavailable" },
      { status: 502 }
    );
  }
}
