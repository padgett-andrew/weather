import { Hono } from "hono";
import { GET as getHealth } from "@/app/api/health/route";
import { GET as getLocationPreviews } from "@/app/api/location/previews/route";
import { GET as getLocationResolve } from "@/app/api/location/resolve/route";
import { GET as getLocationSearch } from "@/app/api/location/search/route";
import { GET as getLocationShowcase } from "@/app/api/location/showcase/route";
import { POST as postTelemetry } from "@/app/api/telemetry/route";
import { GET as getBasemapTile } from "@/app/api/tiles/basemap/[z]/[x]/[y]/route";
import { GET as getAfd } from "@/app/api/weather/afd/route";
import { GET as getAlerts } from "@/app/api/weather/alerts/route";
import { GET as getBriefing } from "@/app/api/weather/briefing/route";
import { GET as getClimate } from "@/app/api/weather/climate/route";
import { GET as getConvective } from "@/app/api/weather/convective/route";
import { GET as getEnsemble } from "@/app/api/weather/ensemble/route";
import { GET as getForecast } from "@/app/api/weather/forecast/route";
import { POST as postInterpret } from "@/app/api/weather/interpret/route";
import { GET as getModels } from "@/app/api/weather/models/route";
import { GET as getObservations } from "@/app/api/weather/observations/route";
import { GET as getWinterMap } from "@/app/api/weather/winter-map/route";
import type { WeatherWorkerEnv } from "@/services/application/request-context";
import { attachRequestWaitUntil, getRequestWaitUntil } from "@/services/application/server-cache";

const HTML_CSP_BASE_DIRECTIVES: readonly string[] = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://opengeo.ncep.noaa.gov https://mapservices.weather.noaa.gov https://mesonet.agron.iastate.edu",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
];

export const HTML_CSP_HTTP = HTML_CSP_BASE_DIRECTIVES.join("; ");
export const HTML_CSP = [...HTML_CSP_BASE_DIRECTIVES, "upgrade-insecure-requests"].join("; ");

export const BASELINE_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Cross-Origin-Opener-Policy": "same-origin",
};

export function isHttpsRequest(request: Request): boolean {
  try {
    if (new URL(request.url).protocol === "https:") return true;
  } catch {
    // Ignore malformed request URLs
  }
  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (forwardedProto) {
    const firstProto = forwardedProto.split(",")[0]?.trim().toLowerCase();
    if (firstProto === "https") return true;
  }
  return false;
}

export function applySecurityHeaders(headers: Headers, isHtml: boolean, isHttps = true): void {
  for (const [name, value] of Object.entries(BASELINE_SECURITY_HEADERS)) {
    if (!isHttps && name === "Strict-Transport-Security") continue;
    headers.set(name, value);
  }
  if (isHtml) {
    headers.set("Content-Security-Policy", isHttps ? HTML_CSP : HTML_CSP_HTTP);
    if (!headers.get("Cache-Control")?.includes("no-store")) {
      headers.set("Cache-Control", "public, max-age=0, must-revalidate");
    }
  }
}

export function createWeatherApiApp() {
  const app = new Hono<{ Bindings: WeatherWorkerEnv }>();

  // Baseline security headers, CSP on HTML, & Workers waitUntil propagation
  app.use("*", async (c, next) => {
    if (!getRequestWaitUntil(c.req.raw)) {
      try {
        const execCtx = c.executionCtx;
        if (execCtx && typeof execCtx.waitUntil === "function") {
          attachRequestWaitUntil(c.req.raw, (promise) => execCtx.waitUntil(promise));
        }
      } catch {
        // Test runtimes have no ExecutionContext
      }
    }
    await next();
    const contentType = c.res.headers.get("Content-Type")?.toLowerCase() ?? "";
    const isHtml =
      contentType.includes("text/html") || c.req.path === "/" || c.req.path === "/index.html";
    applySecurityHeaders(c.res.headers, isHtml, isHttpsRequest(c.req.raw));
  });

  app.get("/api/health", () => getHealth());
  app.post("/api/telemetry", (c) => postTelemetry(c.req.raw, c.env));
  app.get("/api/location/resolve", (c) => getLocationResolve(c.req.raw));
  app.get("/api/location/search", (c) => getLocationSearch(c.req.raw));
  app.get("/api/location/showcase", (c) => getLocationShowcase(c.req.raw));
  app.get("/api/location/previews", (c) => getLocationPreviews(c.req.raw));
  app.get("/api/tiles/basemap/:z/:x/:y", (c) =>
    getBasemapTile(
      c.req.raw,
      {
        params: Promise.resolve({
          z: c.req.param("z"),
          x: c.req.param("x"),
          y: c.req.param("y"),
        }),
      },
      c.env
    )
  );
  app.get("/api/weather/afd", (c) => getAfd(c.req.raw));
  app.get("/api/weather/alerts", (c) => getAlerts(c.req.raw));
  app.get("/api/weather/briefing", (c) => getBriefing(c.req.raw, c.env));
  app.get("/api/weather/climate", (c) => getClimate(c.req.raw));
  app.get("/api/weather/convective", (c) => getConvective(c.req.raw));
  app.get("/api/weather/ensemble", (c) => getEnsemble(c.req.raw));
  app.get("/api/weather/forecast", (c) => getForecast(c.req.raw));
  app.post("/api/weather/interpret", (c) => postInterpret(c.req.raw, c.env));
  app.get("/api/weather/models", (c) => getModels(c.req.raw));
  app.get("/api/weather/observations", (c) => getObservations(c.req.raw));
  app.get("/api/weather/winter-map", (c) => getWinterMap(c.req.raw));

  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404, { "Cache-Control": "no-store" }));

  app.notFound((c) => {
    const res = c.json({ error: "Not found" }, 404, { "Cache-Control": "no-store" });
    applySecurityHeaders(res.headers, false, isHttpsRequest(c.req.raw));
    return res;
  });

  app.onError((err, c) => {
    console.error(
      JSON.stringify({
        level: "error",
        event: "api_unhandled_error",
        method: c.req.method,
        path: c.req.path,
        name: err instanceof Error ? err.name : "UnknownError",
        message: err instanceof Error ? err.message : String(err),
        timestamp: new Date().toISOString(),
      })
    );
    const res = c.json({ error: "Internal server error" }, 500, { "Cache-Control": "no-store" });
    applySecurityHeaders(res.headers, false, isHttpsRequest(c.req.raw));
    return res;
  });

  return app;
}
