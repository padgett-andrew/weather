import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const rootDir = path.resolve(import.meta.dirname, "..", "..");
const srcDir = path.join(rootDir, "src");

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))) {
      results.push(full);
    }
  }
  return results.sort();
}

describe("architecture & runtime invariants", () => {
  it("enforces explicit AbortSignal.timeout on every external fetch adapter in src/providers/ and tile proxy", () => {
    const httpSrc = fs.readFileSync(path.join(srcDir, "providers", "http.ts"), "utf8");
    expect(httpSrc).toContain("AbortSignal.timeout(");

    const providerFiles = walkTsFiles(path.join(srcDir, "providers"));
    expect(providerFiles.length).toBeGreaterThanOrEqual(8);

    const unguardedFetchFiles: string[] = [];
    for (const file of providerFiles) {
      const source = fs.readFileSync(file, "utf8");
      if (/\bfetch\s*\(/.test(source) && !source.includes("AbortSignal.timeout(")) {
        unguardedFetchFiles.push(path.relative(rootDir, file));
      }
      if (!file.endsWith(path.join("providers", "http.ts")) && !/\bfetch\s*\(/.test(source)) {
        expect(
          source,
          `${path.relative(rootDir, file)} should use fetchJson from @/providers/http`
        ).toContain("fetchJson");
      }
    }
    expect(unguardedFetchFiles).toEqual([]);

    const tileRoute = fs.readFileSync(
      path.join(srcDir, "app", "api", "tiles", "basemap", "[z]", "[x]", "[y]", "route.ts"),
      "utf8"
    );
    expect(tileRoute).toContain("AbortSignal.timeout(");
  });

  it("enforces identifying User-Agent header via getNwsUserAgent() across all NWS adapters", () => {
    const nwsFiles = walkTsFiles(path.join(srcDir, "providers", "nws"));
    expect(nwsFiles.length).toBeGreaterThanOrEqual(2);
    for (const file of nwsFiles) {
      const source = fs.readFileSync(file, "utf8");
      expect(source, path.relative(rootDir, file)).toContain("getNwsUserAgent");
      expect(source, path.relative(rootDir, file)).toContain('"User-Agent"');
    }
  });

  it("keeps pure domain modules under src/services/domain/ free of network I/O, process.env, and wall-clock new Date()", () => {
    const domainFiles = walkTsFiles(path.join(srcDir, "services", "domain"));
    expect(domainFiles.length).toBeGreaterThanOrEqual(12);

    const violations: string[] = [];
    for (const file of domainFiles) {
      const source = fs.readFileSync(file, "utf8");
      if (/\bfetch\s*\(/.test(source)) {
        violations.push(`${path.relative(rootDir, file)}: calls fetch()`);
      }
      if (/\bprocess\.env\b/.test(source)) {
        violations.push(`${path.relative(rootDir, file)}: reads process.env`);
      }
      if (/\bnew\s+Date\s*\(\s*\)/.test(source)) {
        violations.push(`${path.relative(rootDir, file)}: calls wall-clock new Date()`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("keeps leaf type definitions under src/lib/types/ free of upward imports", () => {
    const typeFiles = walkTsFiles(path.join(srcDir, "lib", "types"));
    expect(typeFiles.length).toBeGreaterThanOrEqual(2);

    const upwardImports: string[] = [];
    for (const file of typeFiles) {
      const source = fs.readFileSync(file, "utf8");
      for (const match of source.matchAll(/from\s+["'](@\/[^"']+)["']/g)) {
        const target = match[1];
        if (target && !target.startsWith("@/lib/types/")) {
          upwardImports.push(`${path.relative(rootDir, file)} -> ${target}`);
        }
      }
    }
    expect(upwardImports).toEqual([]);
  });

  it("disables scrollWheelZoom by default in RadarMapInner and aligns README with Cloudflare Workers, Node 24 & weather.apadgett.com", () => {
    const radarInner = fs.readFileSync(
      path.join(srcDir, "components", "RadarMapInner.tsx"),
      "utf8"
    );
    expect(radarInner).toContain("scrollWheelZoom: false");

    const readme = fs.readFileSync(path.join(rootDir, "README.md"), "utf8");
    expect(readme).toContain("weather.apadgett.com");
    expect(readme).toContain("Cloudflare Workers");
    expect(readme).toContain("Node 24");
    expect(readme).not.toContain("MSP Meteo");
    expect(readme).not.toContain("node:22-alpine");
    expect(readme).not.toContain("node:24-alpine");
  });

  it("wires bundled skills from @apadgett/design and @apadgett/standards in .agents/skills.json", () => {
    const skillsPath = path.join(rootDir, ".agents", "skills.json");
    expect(fs.existsSync(skillsPath)).toBe(true);

    const content = JSON.parse(fs.readFileSync(skillsPath, "utf8"));
    expect(content.entries).toContainEqual({
      path: "node_modules/@apadgett/design/skills",
    });
    expect(content.entries).toContainEqual({
      path: "node_modules/@apadgett/standards/skills",
    });

    for (const entry of content.entries as Array<{ path: string }>) {
      expect(fs.existsSync(path.join(rootDir, entry.path))).toBe(true);
    }
  });
});
