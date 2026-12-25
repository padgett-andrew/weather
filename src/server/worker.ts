import type { WeatherWorkerEnv } from "@/services/application/request-context";
import { attachRequestWaitUntil } from "@/services/application/server-cache";
import { applySecurityHeaders, createWeatherApiApp, isHttpsRequest } from "./app";

const app = createWeatherApiApp();

export default {
  async fetch(request: Request, env: WeatherWorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (ctx && typeof ctx.waitUntil === "function") {
      attachRequestWaitUntil(request, (promise) => ctx.waitUntil(promise));
    }

    if (url.pathname.startsWith("/api/")) {
      return app.fetch(request, env, ctx);
    }

    if (env?.ASSETS) {
      const assetResponse = await env.ASSETS.fetch(request);
      const headers = new Headers(assetResponse.headers);
      const contentType = headers.get("Content-Type")?.toLowerCase() ?? "";
      const isHtml =
        contentType.includes("text/html") || url.pathname === "/" || url.pathname === "/index.html";
      applySecurityHeaders(headers, isHtml, isHttpsRequest(request));
      return new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    }

    return app.fetch(request, env, ctx);
  },
};
