import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createWeatherApiApp } from "@/server/app";

const rootDir = path.resolve(import.meta.dirname, "..");

describe("Hono weather server security & caching headers", () => {
  it("configures baseline security headers (without HSTS) on API responses", async () => {
    const app = createWeatherApiApp();
    const res = await app.request("/api/health");

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("Referrer-Policy")).toBe("same-origin");
    expect(res.headers.get("Strict-Transport-Security")).toBeNull();
  });

  it("sets Cache-Control no-stale-HTML policy on root / requests", async () => {
    const app = createWeatherApiApp();
    app.get("/", (c) => c.html("<!doctype html><html></html>"));
    const res = await app.request("/");

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
  });

  it("keeps public/theme-init.js in sync with installed @apadgett/design", () => {
    const source = fs.readFileSync(
      path.join(rootDir, "node_modules", "@apadgett", "design", "src", "theme-init.js"),
      "utf8"
    );
    const publicCopy = fs.readFileSync(path.join(rootDir, "public", "theme-init.js"), "utf8");
    expect(publicCopy).toBe(source);
  });
});
