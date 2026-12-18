import { attachRequestWaitUntil } from "@/services/application/server-cache";
import { createWeatherApiApp } from "./app";

interface WorkerEnv {
  ASSETS?: {
    fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  };
  [key: string]: unknown;
}

const app = createWeatherApiApp();

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Bridge Cloudflare Worker string secrets/vars onto process.env for shared providers
    for (const [key, value] of Object.entries(env ?? {})) {
      if (typeof value === "string" && !(key in process.env)) {
        process.env[key] = value;
      }
    }

    if (ctx && typeof ctx.waitUntil === "function") {
      attachRequestWaitUntil(request, (promise) => ctx.waitUntil(promise));
    }

    if (url.pathname.startsWith("/api/")) {
      return app.fetch(request, env, ctx);
    }

    if (env?.ASSETS) {
      const assetResponse = await env.ASSETS.fetch(request);
      const headers = new Headers(assetResponse.headers);
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("X-Frame-Options", "DENY");
      headers.set("Referrer-Policy", "same-origin");
      if (url.pathname === "/" || url.pathname === "/index.html") {
        headers.set("Cache-Control", "public, max-age=0, must-revalidate");
      }
      return new Response(assetResponse.body, {
        status: assetResponse.status,
        statusText: assetResponse.statusText,
        headers,
      });
    }

    return app.fetch(request, env, ctx);
  },
};
