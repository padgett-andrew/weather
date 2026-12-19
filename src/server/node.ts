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

const server = serve(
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
    console.log(
      JSON.stringify({
        level: "info",
        event: "server_started",
        url: `http://${info.address}:${info.port}`,
        timestamp: new Date().toISOString(),
      })
    );
  }
);

let shuttingDown = false;
function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(
    JSON.stringify({
      level: "info",
      event: "server_shutdown",
      signal,
      timestamp: new Date().toISOString(),
    })
  );
  const forceTimer = setTimeout(() => process.exit(1), 10_000);
  forceTimer.unref();
  server.close((err) => {
    clearTimeout(forceTimer);
    process.exit(err ? 1 : 0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
