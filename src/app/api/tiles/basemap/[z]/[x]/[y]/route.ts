import { z } from "zod";
import { isSameOriginTileRequest } from "@/server/http-guards";
import type { WeatherWorkerEnv } from "@/services/application/request-context";
import { getRequestWaitUntil, tileCache } from "@/services/application/server-cache";

const SUBDOMAINS = ["a", "b", "c", "d"] as const;
const MAX_TILE_BYTES = 2 * 1024 * 1024;
const ALLOWED_IMAGE_MIME_RE = /^image\/(?:png|jpeg|webp|avif)$/i;

const tileParamsSchema = z.object({
  z: z.coerce.number().int().min(0).max(15),
  x: z.coerce.number().int().min(0),
  y: z.coerce.number().int().min(0),
});

const retinaSchema = z.enum(["", "@2x"]);
const styleSchema = z.enum([
  "dark",
  "light",
  "dark_nolabels",
  "dark_only_labels",
  "light_nolabels",
  "light_only_labels",
]);

const CARTO_STYLES: Record<z.infer<typeof styleSchema>, string> = {
  dark: "dark_all",
  light: "light_all",
  dark_nolabels: "dark_nolabels",
  dark_only_labels: "dark_only_labels",
  light_nolabels: "light_nolabels",
  light_only_labels: "light_only_labels",
};

class UpstreamTileStatusError extends Error {
  readonly status: number;

  constructor(status: number, message?: string) {
    super(message ?? `Basemap upstream HTTP ${status}`);
    this.status = status;
  }
}

async function readBoundedTileBytes(res: Response): Promise<Uint8Array> {
  const declared = res.headers.get("content-length");
  if (declared !== null) {
    const parsed = Number(declared);
    if (Number.isFinite(parsed) && parsed > MAX_TILE_BYTES) {
      throw new UpstreamTileStatusError(502, "Basemap tile exceeds size limit");
    }
  }

  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > MAX_TILE_BYTES) {
      throw new UpstreamTileStatusError(502, "Basemap tile exceeds size limit");
    }
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_TILE_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new UpstreamTileStatusError(502, "Basemap tile exceeds size limit");
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ z: string; x: string; y: string }> },
  env?: WeatherWorkerEnv
) {
  if (!isSameOriginTileRequest(request)) {
    return Response.json(
      { error: "Cross-origin basemap tile access is not permitted" },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawParams = await context.params;
  const parsed = tileParamsSchema.safeParse(rawParams);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid tile coordinates" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { z: zoom, x, y } = parsed.data;
  const maxIndex = (1 << zoom) - 1;
  if (x > maxIndex || y > maxIndex) {
    return Response.json(
      { error: "Tile coordinate out of bounds" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { searchParams } = new URL(request.url);
  const retinaParsed = retinaSchema.safeParse(searchParams.get("r") ?? "");
  if (!retinaParsed.success) {
    return Response.json(
      { error: "Invalid retina parameter" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const styleParsed = styleSchema.safeParse(searchParams.get("style") ?? "dark");
  if (!styleParsed.success) {
    return Response.json(
      { error: "Invalid style parameter" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const style = styleParsed.data;
  const cartoStyle = CARTO_STYLES[style];
  const subdomain = SUBDOMAINS[(x + y) % SUBDOMAINS.length];
  const upstreamUrl = new URL(
    `https://${subdomain}.basemaps.cartocdn.com/${cartoStyle}/${zoom}/${x}/${y}${retinaParsed.data}.png`
  );

  const apiKey =
    env?.CARTO_API_KEY?.trim() ||
    (typeof process !== "undefined" ? process.env.CARTO_API_KEY?.trim() : "");
  const hasKey = Boolean(apiKey);
  if (apiKey) {
    upstreamUrl.searchParams.set("key", apiKey);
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
          headers: { Accept: "image/png" },
        });

        if (!upstreamRes.ok) {
          throw new UpstreamTileStatusError(upstreamRes.status);
        }

        const rawContentType = upstreamRes.headers.get("Content-Type") || "image/png";
        const mimeType = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";
        if (!ALLOWED_IMAGE_MIME_RE.test(mimeType)) {
          throw new UpstreamTileStatusError(502, "Unexpected basemap tile content type");
        }

        const bytes = await readBoundedTileBytes(upstreamRes);
        return {
          bytes,
          contentType: mimeType,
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
      return Response.json(
        { error: err.message },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }
    return Response.json(
      { error: "Basemap tile upstream unavailable" },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
