import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

describe("next.config.ts", () => {
  it("enables standalone output and unoptimized images for single-container deployment", () => {
    expect(nextConfig.output).toBe("standalone");
    expect(nextConfig.images?.unoptimized).toBe(true);
  });

  it("configures baseline security headers (without HSTS) and root Cache-Control", async () => {
    expect(typeof nextConfig.headers).toBe("function");
    const rules = await nextConfig.headers!();

    const globalRule = rules.find((rule) => rule.source === "/(.*)");
    expect(globalRule).toBeDefined();
    expect(globalRule?.headers).toEqual(
      expect.arrayContaining([
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "same-origin" },
      ])
    );
    expect(
      globalRule?.headers.some(
        (h) => h.key.toLowerCase() === "strict-transport-security"
      )
    ).toBe(false);

    const rootRule = rules.find((rule) => rule.source === "/");
    expect(rootRule).toBeDefined();
    expect(rootRule?.headers).toEqual(
      expect.arrayContaining([
        { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
      ])
    );
  });
});
