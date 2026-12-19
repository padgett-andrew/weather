import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { attachRequestClientIp } from "@/services/application/server-cache";
import { createWeatherApiApp } from "./app";

interface NodeServerBindings {
  readonly incoming?: {
    readonly socket?: {
      readonly remoteAddress?: string;
    };
  };
}

const app = createWeatherApiApp();

app.use("/assets/*", async (c, next) => {
  await next();
  if (c.res.status === 200) {
    c.res.headers.set("Cache-Control", "public, max-age=31536000, immutable");
  }
});

app.use(
  "/*",
  serveStatic({
    root: "./dist/client",
  })
);

app.get(
  "*",
  serveStatic({
    path: "./dist/client/index.html",
  })
);

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const hostname = process.env.HOSTNAME ?? "0.0.0.0";

serve(
  {
    fetch: (request, env) => {
      const remoteAddress = (env as NodeServerBindings | undefined)?.incoming?.socket
        ?.remoteAddress;
      if (remoteAddress) {
        attachRequestClientIp(request, remoteAddress);
      }
      return app.fetch(request, env);
    },
    port,
    hostname,
  },
  (info) => {
    console.log(`[weather] Listening on http://${info.address}:${info.port}`);
  }
);
