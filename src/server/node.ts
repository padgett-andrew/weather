import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createWeatherApiApp } from "./app";

const app = createWeatherApiApp();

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

serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.log(`[weather] Listening on http://${info.address}:${info.port}`);
});
