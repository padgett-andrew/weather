import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/tiles/basemap/[z]/[x]/[y]/route";

describe("/api/tiles/basemap/[z]/[x]/[y] route", () => {
  const originalKey = process.env.CARTO_API_KEY;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalKey === undefined) delete process.env.CARTO_API_KEY;
    else process.env.CARTO_API_KEY = originalKey;
  });

  it("rejects out-of-bounds zoom, tile coordinates, and invalid retina params", async () => {
    const badZoom = await GET(new Request("http://localhost/api/tiles/basemap/22/0/0"), {
      params: Promise.resolve({ z: "22", x: "0", y: "0" }),
    });
    expect(badZoom.status).toBe(400);

    const outOfBounds = await GET(new Request("http://localhost/api/tiles/basemap/2/99/0"), {
      params: Promise.resolve({ z: "2", x: "99", y: "0" }),
    });
    expect(outOfBounds.status).toBe(400);

    const badRetina = await GET(
      new Request("http://localhost/api/tiles/basemap/8/61/91?r=../../evil"),
      { params: Promise.resolve({ z: "8", x: "61", y: "91" }) }
    );
    expect(badRetina.status).toBe(400);

    const badStyle = await GET(
      new Request("http://localhost/api/tiles/basemap/8/61/91?style=../evil"),
      { params: Promise.resolve({ z: "8", x: "61", y: "91" }) }
    );
    expect(badStyle.status).toBe(400);
  });

  it("blocks cross-origin hotlink requests with 403 no-store", async () => {
    const crossReferer = await GET(
      new Request("https://weather.apadgett.com/api/tiles/basemap/8/61/91", {
        headers: { referer: "https://evil.example/page" },
      }),
      { params: Promise.resolve({ z: "8", x: "61", y: "91" }) }
    );
    expect(crossReferer.status).toBe(403);
    expect(crossReferer.headers.get("Cache-Control")).toBe("no-store");

    const crossOrigin = await GET(
      new Request("https://weather.apadgett.com/api/tiles/basemap/8/61/91", {
        headers: { origin: "https://evil.example" },
      }),
      { params: Promise.resolve({ z: "8", x: "61", y: "91" }) }
    );
    expect(crossOrigin.status).toBe(403);

    const crossFetchSite = await GET(
      new Request("https://weather.apadgett.com/api/tiles/basemap/8/61/91", {
        headers: { "sec-fetch-site": "cross-site" },
      }),
      { params: Promise.resolve({ z: "8", x: "61", y: "91" }) }
    );
    expect(crossFetchSite.status).toBe(403);
  });

  it("supports light, dark_nolabels, and dark_only_labels CARTO styles independently", async () => {
    process.env.CARTO_API_KEY = "test-secret-key";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200,
          headers: { "Content-Type": "image/png" },
        })
    );

    const res = await GET(
      new Request("https://weather.apadgett.com/api/tiles/basemap/8/61/91?r=@2x&style=light&v=2", {
        headers: { referer: "https://weather.apadgett.com/" },
      }),
      { params: Promise.resolve({ z: "8", x: "61", y: "91" }) }
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=604800");
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain(
      "basemaps.cartocdn.com/light_all/8/61/91@2x.png"
    );

    const nolabelsRes = await GET(
      new Request(
        "https://weather.apadgett.com/api/tiles/basemap/8/61/91?style=dark_nolabels&v=3",
        { headers: { referer: "https://weather.apadgett.com/" } }
      ),
      { params: Promise.resolve({ z: "8", x: "61", y: "91" }) }
    );
    expect(nolabelsRes.status).toBe(200);
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain(
      "basemaps.cartocdn.com/dark_nolabels/8/61/91.png"
    );

    const labelsRes = await GET(
      new Request(
        "https://weather.apadgett.com/api/tiles/basemap/8/61/91?style=dark_only_labels&v=3",
        { headers: { referer: "https://weather.apadgett.com/" } }
      ),
      { params: Promise.resolve({ z: "8", x: "61", y: "91" }) }
    );
    expect(labelsRes.status).toBe(200);
    expect(String(fetchSpy.mock.calls[2]?.[0])).toContain(
      "basemaps.cartocdn.com/dark_only_labels/8/61/91.png"
    );
  });

  it("attaches CARTO_API_KEY server-side via c.env and returns cached PNG", async () => {
    delete process.env.CARTO_API_KEY;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array([137, 80, 78, 71]), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      })
    );

    const res = await GET(
      new Request("https://weather.apadgett.com/api/tiles/basemap/8/61/91?r=@2x&v=2", {
        headers: { referer: "https://weather.apadgett.com/" },
      }),
      { params: Promise.resolve({ z: "8", x: "61", y: "91" }) },
      { CARTO_API_KEY: "test-secret-key" }
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=604800");

    const calledUrl = String(fetchSpy.mock.calls[0]?.[0]);
    const calledInit = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    expect(calledUrl).toContain("basemaps.cartocdn.com/dark_all/8/61/91@2x.png");
    expect(calledUrl).toContain("key=test-secret-key");
    expect((calledInit.headers as Record<string, string>).Referer).toBeUndefined();
  });

  it("rejects non-image MIME types and oversized upstream tiles with 502 no-store", async () => {
    delete process.env.CARTO_API_KEY;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("<html>error</html>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      })
    );

    const htmlRes = await GET(new Request("http://localhost/api/tiles/basemap/8/61/91"), {
      params: Promise.resolve({ z: "8", x: "61", y: "91" }),
    });
    expect(htmlRes.status).toBe(502);
    expect(htmlRes.headers.get("Cache-Control")).toBe("no-store");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(new Uint8Array(10), {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Content-Length": String(5 * 1024 * 1024),
        },
      })
    );
    const hugeRes = await GET(new Request("http://localhost/api/tiles/basemap/8/61/91"), {
      params: Promise.resolve({ z: "8", x: "61", y: "91" }),
    });
    expect(hugeRes.status).toBe(502);
    expect(hugeRes.headers.get("Cache-Control")).toBe("no-store");
  });

  it("works in keyless mode when CARTO_API_KEY is unset and sends public 24h Cache-Control", async () => {
    delete process.env.CARTO_API_KEY;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array([137, 80, 78, 71]), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      })
    );

    const res = await GET(new Request("http://localhost/api/tiles/basemap/8/61/91"), {
      params: Promise.resolve({ z: "8", x: "61", y: "91" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toContain("public, max-age=86400");
    expect(res.headers.get("Cache-Control")).not.toContain("no-store");
    expect(res.headers.get("X-Cache")).toBe("BYPASS");

    const calledUrl = String(fetchSpy.mock.calls[0]?.[0]);
    expect(calledUrl).toContain("basemaps.cartocdn.com/dark_all/8/61/91.png");
    expect(calledUrl).not.toContain("key=");
  });
});
