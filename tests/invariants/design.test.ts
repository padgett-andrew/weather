import fs from "node:fs";
import path from "node:path";
import { describeAccentContrastMatrix, describeDesignCompliance } from "@apadgett/design/testing";
import { describe, expect, it } from "vitest";
import * as explainers from "@/lib/explainers";

const rootDir = path.resolve(import.meta.dirname, "..", "..");
const srcDir = path.join(rootDir, "src");
const componentsDir = path.join(srcDir, "components");

const read = (rel: string) => fs.readFileSync(path.join(rootDir, rel), "utf8");
const comp = (name: string) => read(`src/components/${name}.tsx`);

function walkTsxFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsxFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".tsx")) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

const WEATHER_FORBIDDEN_COPY: readonly string[] = [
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
  "° spread",
  "{obs.pressureHpa} hPa",
  "Every forecast model stays dry.",
];

describeDesignCompliance({
  rootDir,
  suiteName: "@apadgett/design compliance (weather)",
  sourceDirs: ["src"],
  chartDirs: ["src/components/charts"],
  forbiddenCopyPatterns: WEATHER_FORBIDDEN_COPY,
});

describeAccentContrastMatrix("cerulean");

const PILL_RE =
  /<(?:span|div|p)\b[^>]*\b(?:rounded-full[^>]*\b(?:px|py)-|(?:px|py)-[^>]*\brounded-full|class=["'`{][^>]*\bpill\b)/;

describe("weather-specific UI restraint, loading skeletons & explainer invariants", () => {
  it("delegates Primitives & themeInitPlugin to @apadgett/design v2.0 and uses accessible <Skeleton> across loading views", () => {
    const primitives = read("src/components/ui/Primitives.tsx");
    expect(primitives).toMatch(/SegmentedControl as DesignSegmentedControl/);
    expect(primitives).toMatch(/from "@apadgett\/design\/solid"/);
    expect(primitives).toMatch(/from "@apadgett\/design\/tokens"/);
    expect(primitives).toContain('getChartTheme(theme.resolved(), "cerulean")');
    expect(primitives).toMatch(/<DesignSegmentedControl\b/);
    expect(primitives).toMatch(/export\s*\{\s*Skeleton\s*\}/);

    const viteSrc = read("vite.config.ts");
    expect(viteSrc).toContain("themeInitPlugin");
    expect(viteSrc).toContain('from "@apadgett/design/vite"');

    const globalsCss = read("src/app/globals.css");
    expect(globalsCss).toContain('@import "@apadgett/design/all.css"');
    expect(globalsCss).toContain("data-sky-mood");

    const loadingComponents = [
      "TodayHeroCard",
      "TenDayForecast",
      "MetroStrip",
      "EnsembleChart",
      "ModelComparison",
      "WinterRealityPanel",
      "AfdViewer",
      "RadarMap",
    ];
    for (const name of loadingComponents) {
      const source = comp(name);
      expect(source, `${name} should import Skeleton`).toMatch(/\bSkeleton\b/);
      expect(source, `${name} should render <Skeleton`).toMatch(/<Skeleton\b/);
      expect(source, `${name} should provide role="status"`).toMatch(/role="status"/);
      expect(source, `${name} should provide aria-label="Loading ..."`).toMatch(
        /aria-label="Loading [^"]+"/
      );
    }
  });

  it("enforces micro-label, pill, badge restraint, and forbidden copy sweep across UI & copy files", () => {
    expect(fs.existsSync(path.join(componentsDir, "WhyForecastCard.tsx"))).toBe(false);
    expect(fs.existsSync(path.join(componentsDir, "DeterministicBriefingCard.tsx"))).toBe(false);

    const tsxFiles = walkTsxFiles(componentsDir);
    const copyFiles = [
      path.join(srcDir, "lib", "explainers.ts"),
      path.join(srcDir, "services", "domain", "ai-context.ts"),
      path.join(rootDir, "index.html"),
    ];
    for (const file of copyFiles) {
      const source = fs.readFileSync(file, "utf8");
      for (const phrase of WEATHER_FORBIDDEN_COPY) {
        expect(
          source,
          `${path.relative(rootDir, file)} should not contain "${phrase}"`
        ).not.toContain(phrase);
      }
    }

    let badgeCount = 0;
    for (const file of tsxFiles) {
      const source = fs.readFileSync(file, "utf8");
      const rel = path.relative(rootDir, file);
      expect(source, rel).not.toMatch(/text-\[(9\.5|10)px\]/);
      expect(source, rel).not.toMatch(PILL_RE);
      badgeCount += (source.match(/<Badge\b/g) ?? []).length;
    }
    expect(badgeCount).toBeLessThanOrEqual(6);
  });

  it("enforces composable v2.0 charts, reduced-motion ring, touch controls, OG tags, and location-agnostic copy", () => {
    const hero = `${comp("TodayHeroCard")}\n${comp("HeroOutlookPanels")}`;
    expect(hero).toContain("staleObservedAt");
    expect(hero).toContain("24h precip");
    expect(hero).toContain('label="Sunset"');
    expect(hero).toMatch(/motion-reduce:transition-none/);

    const svgCharts = read("src/components/charts/SvgCharts.tsx");
    expect(svgCharts).toContain("@apadgett/design/solid/charts");
    expect(svgCharts).toContain("<ChartFrame");
    expect(svgCharts).toContain('curve="monotone"');

    const chartReadout = read("src/components/charts/WeatherChartReadout.tsx");
    expect(chartReadout).toMatch(/min-h-\[44px\].*sm:min-h-\[28px\]/);
    expect(chartReadout).toMatch(/aria-label="Clear pinned chart readout"/);

    const metro = comp("MetroStrip");
    expect(metro).toMatch(/<Badge\s+tone="amber"[^>]*>\s*Offline\s*<\/Badge>/);
    expect(metro).not.toContain("pressureHpa");
    expect(metro).not.toContain("hPa");

    const radar = comp("RadarMap");
    expect(radar).toContain('label="Outlook"');
    expect(radar).not.toContain('label="SPC"');
    expect(radar).toContain("formatSpcCategory");
    expect(radar).toContain("<Slider");
    expect(radar).toContain('ariaLabel="Radar frame timeline"');
    expect(comp("RadarMapInner")).toContain("_nolabels");
    expect(comp("RadarMapInner")).toContain("_only_labels");

    const ensChart = comp("EnsembleChart");
    expect(ensChart).toContain("b.validMembers > 0");
    expect(ensChart).toContain("Ensemble chart unavailable.");
    expect(ensChart).not.toContain("P10");

    const mc = comp("ModelComparison");
    expect(mc).toContain('if (qpfIn < 0.005) return "Dry";');
    expect(mc).not.toContain("ecmwf_aifs025_single");
    expect(mc).not.toContain("gem_seamless");

    const aiComp = comp("AiInterpreter");
    expect(aiComp).not.toContain("buildMeteorologicalSnapshot");
    expect(aiComp).not.toContain("snapshotText");

    expect(comp("DashboardClient")).toContain('<SkipLink href="#main-content"');
    expect(comp("DashboardClient")).toContain("data-sky-mood=");
    expect(comp("AfdViewer")).not.toContain("MPX");

    const html = read("index.html");
    expect(html).toContain("<title>Weather</title>");
    expect(html).not.toContain("Minneapolis");
    expect(html).toContain('property="og:image"');
    expect(html).toContain('name="twitter:card"');
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(fs.existsSync(path.join(rootDir, "public/manifest.webmanifest"))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, "public/apple-touch-icon.png"))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, "public/icon-192.png"))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, "public/icon-512.png"))).toBe(true);
    expect(fs.existsSync(path.join(rootDir, "public/og-image.png"))).toBe(true);

    const viteSrc = read("vite.config.ts");
    expect(viteSrc).toContain("/plus-jakarta-sans-latin-(?!ext\\b)[^/]+\\.woff2$/i");
    const fontRe = /plus-jakarta-sans-latin-(?!ext\b)[^/]+\.woff2$/i;
    expect(fontRe.test("assets/plus-jakarta-sans-latin-ext-wght-normal-AbCd1234.woff2")).toBe(
      false
    );
    expect(fontRe.test("assets/plus-jakarta-sans-latin-wght-normal-XyZ5678.woff2")).toBe(true);

    const popSrc = read("src/services/domain/pop-deconstruct.ts");
    expect(popSrc).not.toContain("Light precip possible");
    expect(popSrc).not.toContain("Significant precip likely");
    expect(popSrc).not.toContain("Light precip likely");

    expect(read("src/services/domain/nuance-synthesis.ts")).not.toContain(
      "DeterministicBriefingBullet"
    );
    const aiSrc = read("src/services/domain/ai-context.ts");
    expect(aiSrc).not.toContain("[TWIN CITIES METARs]");
    expect(aiSrc).not.toContain("[NWS MPX AFD]");
  });

  it("enforces explainer edge cases and null safety", () => {
    expect(explainers.buildAfdExplainer("   ").title).toBe("NWS Discussion");
    expect(
      explainers.buildDewPointExplainer({ dewpointF: null, comfortLabel: "" }).currentReading
    ).toBeUndefined();
    expect(
      explainers.buildPopRealityExplainer({
        agreementPct: null,
        wetMembers: 0,
        validMembers: 0,
        conditionalP50In: null,
        conditionalP90In: null,
      }).currentReading
    ).toBeUndefined();
    expect(
      explainers.buildThermalSlrExplainer({
        pTypeLabel: "freezing-rain-risk",
        slr: null,
      }).currentReading
    ).toBe("Freezing Rain");
    expect(
      explainers.buildEnsembleSpreadExplainer({
        totalMembers: 100,
        p10: 0,
        p50: 0,
        p90: 0,
      }).currentReading
    ).toBe("Dry next 72h");
    expect(
      explainers.buildEnsembleSpreadExplainer({
        totalMembers: 100,
        p10: 0.1,
        p50: 0.4,
        p90: 0.9,
      }).currentReading
    ).toBe('72h Low 0.1" · Median 0.4" · High 0.9"');
    expect(
      explainers.buildEnsembleSpreadExplainer({
        totalMembers: 0,
        p10: null,
        p50: null,
        p90: null,
      }).currentReading
    ).toBeUndefined();
  });
});
