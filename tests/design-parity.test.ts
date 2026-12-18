import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const rootDir = path.resolve(import.meta.dirname, "..");
const srcDir = path.join(rootDir, "src");
const componentsDir = path.join(srcDir, "components");
const chartsDir = path.join(componentsDir, "charts");
const designCssDir = path.join(rootDir, "node_modules", "@apadgett", "design", "src", "css");

function walkFiles(dir: string, exts: ReadonlySet<string>): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, exts));
    } else if (entry.isFile() && exts.has(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function parseCssCustomProps(blockBody: string): Record<string, string> {
  const vars: Record<string, string> = {};
  const propRe = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  for (const match of blockBody.matchAll(propRe)) {
    vars[match[1]!] = match[2]!.trim();
  }
  return vars;
}

function resolveCssVar(value: string, vars: Record<string, string>): string {
  const refMatch = /^var\((--[a-z0-9-]+)\)$/i.exec(value.trim());
  if (!refMatch) return value.trim();
  const target = vars[refMatch[1]!];
  if (!target) {
    throw new Error(`Unresolved CSS variable reference: ${refMatch[1]}`);
  }
  return resolveCssVar(target, vars);
}

describe("@apadgett/design v1.4.2 parity, skeletons, motion & mobile ergonomics", () => {
  it("pins @apadgett/design to #v1.4.2 in package.json and resolves 1.4.2 in package-lock.json", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.["@apadgett/design"]).toBe(
      "github:padgett-andrew/padgett-design#v1.4.2"
    );

    const lock = JSON.parse(fs.readFileSync(path.join(rootDir, "package-lock.json"), "utf8")) as {
      packages?: Record<string, { version?: string; resolved?: string }>;
    };
    const installed = lock.packages?.["node_modules/@apadgett/design"];
    expect(installed?.version).toBe("1.4.2");
  });

  it("removes all hand-rolled animate-pulse placeholders across src/components/**/*.tsx", () => {
    const tsxFiles = walkFiles(componentsDir, new Set([".tsx"]));
    expect(tsxFiles.length).toBeGreaterThan(0);

    const offenders: string[] = [];
    for (const file of tsxFiles) {
      const source = fs.readFileSync(file, "utf8");
      if (source.includes("animate-pulse")) {
        offenders.push(path.relative(rootDir, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("uses borderless v1.4.0 <Skeleton> with accessible loading status across all 8 loading components", () => {
    const loadingComponents = [
      "TodayHeroCard.tsx",
      "TenDayForecast.tsx",
      "MetroStrip.tsx",
      "EnsembleChart.tsx",
      "ModelComparison.tsx",
      "WinterRealityPanel.tsx",
      "AfdViewer.tsx",
      "RadarMap.tsx",
    ];

    for (const filename of loadingComponents) {
      const source = fs.readFileSync(path.join(componentsDir, filename), "utf8");
      expect(source, `${filename} should import Skeleton`).toMatch(/\bSkeleton\b/);
      expect(source, `${filename} should render <Skeleton`).toMatch(/<Skeleton\b/);
      expect(source, `${filename} should provide role="status"`).toMatch(/role="status"/);
      expect(source, `${filename} should provide aria-label="Loading ..."`).toMatch(
        /aria-label="Loading [^"]+"/
      );
    }

    const radarMap = fs.readFileSync(path.join(componentsDir, "RadarMap.tsx"), "utf8");
    expect(radarMap).toMatch(/h-80\s+w-full\s+sm:h-96/);
  });

  it("guards every animate-spin occurrence in src/ with motion-reduce:animate-none", () => {
    const srcFiles = walkFiles(srcDir, new Set([".ts", ".tsx", ".css"]));
    const spinLines: string[] = [];
    const unguarded: string[] = [];

    for (const file of srcFiles) {
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (line.includes("animate-spin")) {
          const ref = `${path.relative(rootDir, file)}:${idx + 1}`;
          spinLines.push(ref);
          if (!line.includes("motion-reduce:animate-none")) {
            unguarded.push(ref);
          }
        }
      });
    }

    expect(spinLines.length).toBeGreaterThanOrEqual(3);
    expect(unguarded).toEqual([]);
  });

  it("enforces font-size >= 12 on every SVG <text> element in src/components/charts/", () => {
    const chartFiles = walkFiles(chartsDir, new Set([".tsx"]));
    let textElementsChecked = 0;

    for (const file of chartFiles) {
      const source = fs.readFileSync(file, "utf8");
      const textTags = source.match(/<text\b[\s\S]*?>/g) ?? [];
      for (const tag of textTags) {
        textElementsChecked += 1;
        const sizeMatch = /font-size="(\d+(?:\.\d+)?)"/.exec(tag);
        expect(sizeMatch, `Missing numeric font-size in ${path.basename(file)}: ${tag}`).not.toBeNull();
        expect(Number(sizeMatch![1])).toBeGreaterThanOrEqual(12);
      }
    }

    expect(textElementsChecked).toBeGreaterThanOrEqual(3);
  });

  it("ensures AppHeader brand button preserves a visible :focus-visible indicator", () => {
    const header = fs.readFileSync(path.join(componentsDir, "AppHeader.tsx"), "utf8");
    const brandButtonMatch = /<button[\s\S]*?onClick=\{\(\) => props\.onSelectTab\("today"\)\}[\s\S]*?>/.exec(
      header
    );
    expect(brandButtonMatch).not.toBeNull();
    const buttonTag = brandButtonMatch![0];

    if (buttonTag.includes("focus-visible:outline-none")) {
      expect(buttonTag).toMatch(/focus-visible:ring-\d/);
    }
  });

  it("delegates SegmentedControl, re-exports Skeleton, and matches @apadgett/design cerulean tokens in Primitives.tsx", () => {
    const primitives = fs.readFileSync(path.join(componentsDir, "ui", "Primitives.tsx"), "utf8");

    expect(primitives).toMatch(/SegmentedControl as DesignSegmentedControl/);
    expect(primitives).toMatch(/from "@apadgett\/design\/solid"/);
    expect(primitives).toMatch(/<DesignSegmentedControl\b/);
    expect(primitives).toMatch(/export\s*\{\s*Skeleton,\s*type SkeletonProps\s*\}/);

    const tokensCss = fs.readFileSync(path.join(designCssDir, "tokens.css"), "utf8");
    const accentsCss = fs.readFileSync(path.join(designCssDir, "accents.css"), "utf8");

    const darkMatch = /:root,\s*html\.dark\s*\{([\s\S]*?)\n\}/.exec(tokensCss);
    const lightMatch = /html\.light\s*\{([\s\S]*?)\n\}/.exec(tokensCss);
    const ceruleanMatch = /\[data-accent="cerulean"\]\s*\{([\s\S]*?)\n\}/.exec(accentsCss);

    expect(darkMatch).not.toBeNull();
    expect(lightMatch).not.toBeNull();
    expect(ceruleanMatch).not.toBeNull();

    const darkVars = parseCssCustomProps(darkMatch![1]!);
    const lightVars = { ...darkVars, ...parseCssCustomProps(lightMatch![1]!) };
    const ceruleanVars = parseCssCustomProps(ceruleanMatch![1]!);

    const expectedTokenByKey: Record<string, string> = {
      grid: "--pd-color-chart-grid",
      axis: "--pd-color-chart-axis",
      tooltipBg: "--pd-color-surface",
      tooltipBorder: "--pd-color-border-strong",
      tooltipText: "--pd-color-text",
      accent: ceruleanVars["--pd-color-accent"] ?? "",
      accentBright: ceruleanVars["--pd-color-accent-bright"] ?? "",
      teal: "--pd-color-teal",
      sage: "--pd-color-sage",
      amber: "--pd-color-amber",
      violet: "--pd-color-violet",
      rose: "--pd-color-rose",
      muted: "--pd-color-muted",
    };

    const chartThemeBodyMatch = /export function useChartTheme\(\)[\s\S]*?return\s*\{([\s\S]*?)\};/.exec(
      primitives
    );
    expect(chartThemeBodyMatch).not.toBeNull();
    const body = chartThemeBodyMatch![1]!;

    for (const [key, tokenOrRef] of Object.entries(expectedTokenByKey)) {
      const pairMatch = new RegExp(
        `${key}:\\s*isLight\\s*\\?\\s*"([^"]+)"\\s*:\\s*"([^"]+)"`
      ).exec(body);
      expect(pairMatch, `Missing ${key} in useChartTheme()`).not.toBeNull();

      const [, actualLight, actualDark] = pairMatch!;
      const expectedLight = tokenOrRef.startsWith("var(")
        ? resolveCssVar(tokenOrRef, lightVars)
        : resolveCssVar(`var(${tokenOrRef})`, lightVars);
      const expectedDark = tokenOrRef.startsWith("var(")
        ? resolveCssVar(tokenOrRef, darkVars)
        : resolveCssVar(`var(${tokenOrRef})`, darkVars);

      expect(actualLight, `${key} light parity`).toBe(expectedLight);
      expect(actualDark, `${key} dark parity`).toBe(expectedDark);
    }
  });

  it("enforces 44px mobile touch targets and reduced-motion transitions on upgraded controls", () => {
    const svgCharts = fs.readFileSync(path.join(chartsDir, "SvgCharts.tsx"), "utf8");
    expect(svgCharts).toMatch(/min-h-\[44px\].*sm:min-h-\[28px\]/);
    expect(svgCharts).toMatch(/aria-label="Clear pinned chart readout"[\s\S]*?h-11\s+w-11/);

    const forecastGraphs = fs.readFileSync(path.join(componentsDir, "ForecastGraphs.tsx"), "utf8");
    expect(forecastGraphs).toMatch(/min-h-\[44px\][\s\S]*?sm:min-h-\[34px\]/);

    const radarMap = fs.readFileSync(path.join(componentsDir, "RadarMap.tsx"), "utf8");
    expect(radarMap).toMatch(/aria-label="Radar frame timeline"[\s\S]*?h-11\s+flex-1[\s\S]*?sm:h-9/);
    expect(radarMap).toMatch(/function LayerToggle[\s\S]*?min-h-\[44px\]/);

    const hero = fs.readFileSync(path.join(componentsDir, "TodayHeroCard.tsx"), "utf8");
    expect(hero).toMatch(/transition-all duration-500 motion-reduce:transition-none/);
  });

  it("keeps UI components and explainers free of leaked jargon, citations, and removed duplicate cards", () => {
    expect(fs.existsSync(path.join(componentsDir, "WhyForecastCard.tsx"))).toBe(false);
    expect(fs.existsSync(path.join(componentsDir, "DeterministicBriefingCard.tsx"))).toBe(false);

    const uiFiles = [
      ...walkFiles(componentsDir, new Set([".tsx"])),
      path.join(srcDir, "lib", "explainers.ts"),
    ];
    const forbidden = [
      "Warm Midnight / Alabaster Light",
      "Liquid QPF (×100)",
      "% scale",
      "Instant Deterministic Synthesis",
      "Joslyn & Savelli",
      "Magnus-Tetens",
      "Bourgouin",
      "Partial upstream data:",
      "NWP upstream rate-limited",
      "IEM composite reflectivity loop",
      "Dry subsidence",
      "Steady synoptic",
      "Current signal",
      "0 ft = freezing at ground",
      "≤ 28°F supports snow",
      "Steady breeze",
      "Calm / —",
      "Loop 50m",
      "No snow signal",
      "Stable profile",
      "ensemble members",
      "vs normal",
      "Wet models",
      "SPC Day 1",
      "% clouds",
      "perturbed",
      "uppercase tracking-wider",
      "uppercase tracking-wide",
      "text-[9.5px]",
      "° spread",
      "{obs.pressureHpa} hPa",
    ];

    for (const file of uiFiles) {
      const source = fs.readFileSync(file, "utf8");
      for (const phrase of forbidden) {
        expect(source, `${path.relative(rootDir, file)} should not contain "${phrase}"`).not.toContain(
          phrase
        );
      }
    }
  });

  it("locks in F15/F16 anti-clutter and location-agnostic copy invariants", () => {
    const hero = fs.readFileSync(path.join(componentsDir, "TodayHeroCard.tsx"), "utf8");
    expect(hero).not.toMatch(/<Badge\b/);

    const metro = fs.readFileSync(path.join(componentsDir, "MetroStrip.tsx"), "utf8");
    expect(metro).toMatch(/<Badge\s+tone="amber"[^>]*>\s*Offline\s*<\/Badge>/);
    expect(metro).not.toContain("pressureHpa");
    expect(metro).not.toContain("° spread");
    expect(metro).not.toContain("offline</Badge>");

    const radarMap = fs.readFileSync(path.join(componentsDir, "RadarMap.tsx"), "utf8");
    expect(radarMap).not.toMatch(/<Badge\b/);
    expect(radarMap).not.toContain('label="SPC"');
    expect(radarMap).not.toContain("{props.location.nexradSite} Radar");
    expect(radarMap).toContain("formatSpcCategory");

    const radarMapInner = fs.readFileSync(path.join(componentsDir, "RadarMapInner.tsx"), "utf8");
    expect(radarMapInner).toContain("formatSpcCategory");

    const indexHtml = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
    expect(indexHtml).toContain("<title>Weather</title>");
    expect(indexHtml).not.toContain("Minneapolis");

    const popDeconstruct = fs.readFileSync(
      path.join(srcDir, "services", "pop-deconstruct.ts"),
      "utf8"
    );
    expect(popDeconstruct).not.toContain("Every forecast model stays dry.");
    expect(popDeconstruct).not.toContain("Light precip possible");
    expect(popDeconstruct).not.toContain("Significant precip likely");
    expect(popDeconstruct).not.toContain("Light precip likely");

    const nuanceSynthesis = fs.readFileSync(
      path.join(srcDir, "services", "nuance-synthesis.ts"),
      "utf8"
    );
    expect(nuanceSynthesis).not.toContain("DeterministicBriefingBullet");

    const aiContext = fs.readFileSync(path.join(srcDir, "services", "ai-context.ts"), "utf8");
    expect(aiContext).not.toContain("[TWIN CITIES METARs]");
    expect(aiContext).not.toContain("[NWS MPX AFD]");
  });
});
