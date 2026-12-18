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

export function createWeatherApiApp() {
  const app = new Hono();

  // Baseline security headers & Workers waitUntil propagation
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
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "same-origin");
    if (c.req.path === "/") {
      c.header("Cache-Control", "public, max-age=0, must-revalidate");
    }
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

  return app;
}
