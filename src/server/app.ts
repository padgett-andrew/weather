import { Hono } from "hono";
import { GET as getHealth } from "@/app/api/health/route";
import { GET as getLocationResolve } from "@/app/api/location/resolve/route";
import { GET as getLocationSearch } from "@/app/api/location/search/route";
import { GET as getBasemapTile } from "@/app/api/tiles/basemap/[z]/[x]/[y]/route";
import { GET as getAfd } from "@/app/api/weather/afd/route";
import { GET as getClimate } from "@/app/api/weather/climate/route";
import { GET as getConvective } from "@/app/api/weather/convective/route";
import { GET as getEnsemble } from "@/app/api/weather/ensemble/route";
import { GET as getForecast } from "@/app/api/weather/forecast/route";
import { POST as postInterpret } from "@/app/api/weather/interpret/route";
import { GET as getModels } from "@/app/api/weather/models/route";
import { GET as getObservations } from "@/app/api/weather/observations/route";
import { attachRequestWaitUntil, getRequestWaitUntil } from "@/services/application/server-cache";

const HTML_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://mesonet.agron.iastate.edu",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

const PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(self)";

export function applySecurityHeaders(headers: Headers, isHtml: boolean): void {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "same-origin");
  headers.set("Permissions-Policy", PERMISSIONS_POLICY);
  if (isHtml) {
    headers.set("Content-Security-Policy", HTML_CSP);
    if (!headers.get("Cache-Control")?.includes("no-store")) {
      headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    }
  }
}

export function createWeatherApiApp() {
  const app = new Hono();

  // Baseline security headers, CSP on HTML, & Workers waitUntil propagation
  app.use("*", async (c, next) => {
    if (!getRequestWaitUntil(c.req.raw)) {
      try {
        const execCtx = c.executionCtx;
        if (execCtx && typeof execCtx.waitUntil === "function") {
          attachRequestWaitUntil(c.req.raw, (promise) => execCtx.waitUntil(promise));
        }
      } catch {
        // Node/test runtimes have no ExecutionContext
      }
    }
    await next();
    const contentType = c.res.headers.get("Content-Type")?.toLowerCase() ?? "";
    const isHtml =
      contentType.includes("text/html") || c.req.path === "/" || c.req.path === "/index.html";
    applySecurityHeaders(c.res.headers, isHtml);
  });

  app.get("/api/health", () => getHealth());
  app.get("/api/location/resolve", (c) => getLocationResolve(c.req.raw));
  app.get("/api/location/search", (c) => getLocationSearch(c.req.raw));
  app.get("/api/tiles/basemap/:z/:x/:y", (c) =>
    getBasemapTile(c.req.raw, {
      params: Promise.resolve({
        z: c.req.param("z"),
        x: c.req.param("x"),
        y: c.req.param("y"),
      }),
    })
  );
  app.get("/api/weather/afd", (c) => getAfd(c.req.raw));
  app.get("/api/weather/climate", (c) => getClimate(c.req.raw));
  app.get("/api/weather/convective", (c) => getConvective(c.req.raw));
  app.get("/api/weather/ensemble", (c) => getEnsemble(c.req.raw));
  app.get("/api/weather/forecast", (c) => getForecast(c.req.raw));
  app.post("/api/weather/interpret", (c) => postInterpret(c.req.raw));
  app.get("/api/weather/models", (c) => getModels(c.req.raw));
  app.get("/api/weather/observations", (c) => getObservations(c.req.raw));

  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404, { "Cache-Control": "no-store" }));

  app.notFound((c) => {
    const res = c.json({ error: "Not found" }, 404, { "Cache-Control": "no-store" });
    applySecurityHeaders(res.headers, false);
    return res;
  });

  app.onError((_err, c) => {
    const res = c.json({ error: "Internal server error" }, 500, { "Cache-Control": "no-store" });
    applySecurityHeaders(res.headers, false);
    return res;
  });

  return app;
}
