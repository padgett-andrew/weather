import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getWeatherChartTheme } from "@/components/ui/Primitives";
import * as explainers from "@/lib/explainers";

const rootDir = path.resolve(import.meta.dirname, "..", "..");
const srcDir = path.join(rootDir, "src");
const componentsDir = path.join(srcDir, "components");
const chartsDir = path.join(componentsDir, "charts");
const designCssDir = path.join(rootDir, "node_modules", "@apadgett", "design", "src", "css");

const read = (rel: string) => fs.readFileSync(path.join(rootDir, rel), "utf8");
const comp = (name: string) => read(`src/components/${name}.tsx`);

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

const PILL_RE =
  /<(?:span|div|p)\b[^>]*\b(?:rounded-full[^>]*\b(?:px|py)-|(?:px|py)-[^>]*\brounded-full|class=["'`{][^>]*\bpill\b)/;
const ANY_PILL_RE = new RegExp(`<Badge\\b|${PILL_RE.source}`);

describe("@apadgett/design parity, skeletons, motion, mobile ergonomics & anti-clutter invariants", () => {
  it("keeps @apadgett/design package.json tag, package-lock.json version, and public/theme-init.js in sync", () => {
    const pkg = JSON.parse(read("package.json")) as {
      dependencies?: Record<string, string>;
    };
    const spec = pkg.dependencies?.["@apadgett/design"] ?? "";
    const tagMatch = /^github:padgett-andrew\/padgett-design#v(\d+\.\d+\.\d+)$/.exec(spec);
    expect(tagMatch, `Unexpected @apadgett/design spec: ${spec}`).not.toBeNull();
    const expectedVersion = tagMatch![1]!;

    const lock = JSON.parse(read("package-lock.json")) as {
      packages?: Record<string, { version?: string }>;
    };
    expect(lock.packages?.["node_modules/@apadgett/design"]?.version).toBe(expectedVersion);

    const installedInit = fs.readFileSync(
      path.join(rootDir, "node_modules", "@apadgett", "design", "src", "theme-init.js"),
      "utf8"
    );
    expect(read("public/theme-init.js")).toBe(installedInit);
  });

  it("removes all hand-rolled animate-pulse placeholders and uses accessible <Skeleton> across all 8 loading views", () => {
    const tsxFiles = walkFiles(componentsDir, new Set([".tsx"]));
    const pulseOffenders = tsxFiles
      .filter((f) => fs.readFileSync(f, "utf8").includes("animate-pulse"))
      .map((f) => path.relative(rootDir, f));
    expect(pulseOffenders).toEqual([]);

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
    expect(comp("RadarMap")).toMatch(/h-80\s+w-full\s+sm:h-96/);
  });

  it("guards every animate-spin in src/ with motion-reduce:animate-none and enforces >= 12px SVG chart text", () => {
    const srcFiles = walkFiles(srcDir, new Set([".ts", ".tsx", ".css"]));
    const spinLines: string[] = [];
    const unguarded: string[] = [];
    for (const file of srcFiles) {
      fs.readFileSync(file, "utf8")
        .split(/\r?\n/)
        .forEach((line, idx) => {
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

    const allComponentTsx = walkFiles(componentsDir, new Set([".tsx"]));
    let textCount = 0;
    for (const file of allComponentTsx) {
      const tags = fs.readFileSync(file, "utf8").match(/<text\b[\s\S]*?>/g) ?? [];
      for (const tag of tags) {
        textCount += 1;
        const sizeMatch = /font-size="(\d+(?:\.\d+)?)"/.exec(tag);
        expect(
          sizeMatch,
          `Missing numeric font-size in ${path.basename(file)}: ${tag}`
        ).not.toBeNull();
        expect(Number(sizeMatch![1])).toBeGreaterThanOrEqual(12);
      }
    }
    expect(textCount).toBeGreaterThanOrEqual(3);
  });

  it("preserves :focus-visible ring on AppHeader brand button and delegates primitives & cerulean tokens cleanly", () => {
    const header = comp("AppHeader");
    const brandBtn =
      /<button[\s\S]*?onClick=\{\(\) => props\.onSelectTab\("today"\)\}[\s\S]*?>/.exec(header);
    expect(brandBtn).not.toBeNull();
    if (brandBtn![0].includes("focus-visible:outline-none")) {
      expect(brandBtn![0]).toMatch(/focus-visible:ring-\d/);
    }

    const primitives = read("src/components/ui/Primitives.tsx");
    expect(primitives).toMatch(/SegmentedControl as DesignSegmentedControl/);
    expect(primitives).toMatch(/from "@apadgett\/design\/solid"/);
    expect(primitives).toMatch(/<DesignSegmentedControl\b/);
    expect(primitives).toMatch(/export\s*\{\s*Skeleton\s*\}/);

    const tokensCss = fs.readFileSync(path.join(designCssDir, "tokens.css"), "utf8");
    const accentsCss = fs.readFileSync(path.join(designCssDir, "accents.css"), "utf8");
    const darkVars = parseCssCustomProps(
      /:root,\s*html\.dark\s*\{([\s\S]*?)\n\}/.exec(tokensCss)![1]!
    );
    const lightVars = {
      ...darkVars,
      ...parseCssCustomProps(/html\.light\s*\{([\s\S]*?)\n\}/.exec(tokensCss)![1]!),
    };
    const ceruleanVars = parseCssCustomProps(
      /\[data-accent="cerulean"\]\s*\{([\s\S]*?)\n\}/.exec(accentsCss)![1]!
    );

    const expectedByKey = {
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
    } as const;

    const lightTheme = getWeatherChartTheme(true);
    const darkTheme = getWeatherChartTheme(false);
    for (const [key, tokenOrRef] of Object.entries(expectedByKey) as Array<
      [keyof typeof expectedByKey, string]
    >) {
      const expectedLight = tokenOrRef.startsWith("var(")
        ? resolveCssVar(tokenOrRef, lightVars)
        : resolveCssVar(`var(${tokenOrRef})`, lightVars);
      const expectedDark = tokenOrRef.startsWith("var(")
        ? resolveCssVar(tokenOrRef, darkVars)
        : resolveCssVar(`var(${tokenOrRef})`, darkVars);
      expect(lightTheme[key], `${key} light parity`).toBe(expectedLight);
      expect(darkTheme[key], `${key} dark parity`).toBe(expectedDark);
    }
  });

  it("enforces 44px mobile touch targets and reduced-motion transitions on interactive controls", () => {
    const chartLayers = fs.readFileSync(path.join(chartsDir, "SvgChartLayers.tsx"), "utf8");
    expect(chartLayers).toMatch(/min-h-\[44px\].*sm:min-h-\[28px\]/);
    expect(chartLayers).toMatch(/aria-label="Clear pinned chart readout"[\s\S]*?h-11\s+w-11/);

    expect(comp("ForecastGraphs")).toMatch(/min-h-\[44px\][\s\S]*?sm:min-h-\[34px\]/);
    expect(comp("RadarMap")).toMatch(
      /aria-label="Radar frame timeline"[\s\S]*?h-11\s+flex-1[\s\S]*?sm:h-9/
    );
    expect(comp("RadarMap")).toMatch(/function LayerToggle[\s\S]*?min-h-\[44px\]/);
    expect(comp("TodayHeroCard")).toMatch(
      /transition-all duration-500 motion-reduce:transition-none/
    );
  });

  it("enforces forbidden-phrase, micro-label, pill, and exact 4-Badge anti-clutter sweep", () => {
    expect(fs.existsSync(path.join(componentsDir, "WhyForecastCard.tsx"))).toBe(false);
    expect(fs.existsSync(path.join(componentsDir, "DeterministicBriefingCard.tsx"))).toBe(false);

    const tsxFiles = walkFiles(componentsDir, new Set([".tsx"]));
    const forbidden = [
      "Warm Midnight / Alabaster Light",
      "Warm Midnight Sanctuary",
      "Alabaster Linen",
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
      "Every forecast model stays dry.",
    ];

    const copyFiles = [
      ...tsxFiles,
      path.join(srcDir, "lib", "explainers.ts"),
      path.join(srcDir, "services", "domain", "ai-context.ts"),
      path.join(rootDir, "index.html"),
    ];
    for (const file of copyFiles) {
      const source = fs.readFileSync(file, "utf8");
      for (const phrase of forbidden) {
        expect(
          source,
          `${path.relative(rootDir, file)} should not contain "${phrase}"`
        ).not.toContain(phrase);
      }
    }

    const badges: string[] = [];
    for (const file of tsxFiles) {
      const source = fs.readFileSync(file, "utf8");
      const rel = path.relative(rootDir, file);
      expect(source, rel).not.toMatch(/\buppercase\b|text-\[(9\.5|10)px\]/);
      expect(source, rel).not.toMatch(PILL_RE);
      for (const _ of source.match(/<Badge\b/g) ?? []) {
        badges.push(path.basename(file));
      }
    }
    expect(badges.join(",")).toBe(
      "MetroStrip.tsx,ModelComparison.tsx,ModelComparison.tsx,WinterRealityPanel.tsx"
    );
  });

  it("enforces per-panel restraint, null safety, and location-agnostic copy invariants", () => {
    const hero = comp("TodayHeroCard");
    expect(hero).not.toMatch(ANY_PILL_RE);
    expect(hero).toContain("staleObservedAt");
    expect(hero).toContain('<span class="text-[11px] font-medium text-muted">Precip</span>');
    expect(hero).toContain('label="Sunset"');
    expect(hero).toContain("<Show when={props.detail}>");

    const metro = comp("MetroStrip");
    expect(metro).toMatch(/<Badge\s+tone="amber"[^>]*>\s*Offline\s*<\/Badge>/);
    expect(metro).not.toContain("pressureHpa");
    expect(metro).not.toContain("hPa");
    expect(metro).not.toContain("Gauge");
    expect(metro).toMatch(
      /<Show\s+when=\{humanName\(\)\}(?:(?!<\/Show>)[\s\S])*?font-semibold text-text[^>]*>\s*\{(?:name|humanName)\(\)\}[\s\S]*?<Show\s+when=\{humanName\(\)\}>\s*<p\b[^>]*text-muted[^>]*>\s*\{obs\.stationId\}/
    );

    const radar = comp("RadarMap");
    expect(radar).not.toMatch(ANY_PILL_RE);
    expect(radar).toContain('label="Outlook"');
    expect(radar).not.toContain('label="SPC"');
    expect(radar).not.toContain("{props.location.nexradSite} Radar");
    expect(radar).toContain("formatSpcCategory");
    expect(comp("RadarMapInner")).toContain("formatSpcCategory");

    const ensChart = comp("EnsembleChart");
    expect(ensChart).not.toMatch(ANY_PILL_RE);
    expect(ensChart).toContain("b.validMembers > 0");
    expect(ensChart).toContain("Dry across models over the next 72 hours.");
    expect(ensChart).toContain("Ensemble chart unavailable.");
    expect(ensChart).not.toContain("P10");

    const mc = comp("ModelComparison");
    expect(mc).toContain('if (qpfIn < 0.005) return "Dry";');
    expect(mc).toContain("(m.peakCape24hJKg ?? 0) >= 500");
    expect(mc).toContain("CAPE (J/kg)");
    expect(mc.match(/<Badge\s+tone="amber"[^>]*>\s*N\/A\s*<\/Badge>/g)).toHaveLength(2);

    const daySummary = comp("ForecastDaySummary");
    expect(daySummary).toContain('label="Clouds"');
    expect(daySummary).not.toContain('label="Sky"');

    const wp = comp("WinterRealityPanel");
    expect(wp).toContain("<Show when={showSnowRatio()}>");
    expect(wp).toContain("<Show when={showRefreeze()}>");
    expect(wp).toContain("<Badge tone={pt().tone}>{pt().label}</Badge>");

    const ab = comp("AlertBanner");
    expect(ab).toContain("temporarily unavailable.");
    expect(ab).toContain('aria-expanded={isOpen() ? "true" : "false"}');

    const locSheet = comp("LocationSheet");
    expect(locSheet).toContain("props.favorites.some((f) => f.id !== props.activeLocation.id)");
    expect(locSheet).toContain("Saved locations");

    const tabContent = comp("DashboardTabContent");
    expect(tabContent).toContain("stations={props.activeLocation.stations}");
    expect(tabContent).toContain('<PanelErrorBoundary title="Radar">');
    expect(tabContent).toMatch(
      /<Show\s+when=\{shouldShowThermalProfile\(props\.models\?\.winter \?\? null\)\}>(?:(?!<\/Show>)[\s\S])*?<WinterRealityPanel\b/
    );

    const aiComp = comp("AiInterpreter");
    expect(aiComp).not.toContain("buildMeteorologicalSnapshot");
    expect(aiComp).not.toContain("snapshotText");

    expect(comp("AfdViewer")).not.toContain("MPX");
    expect(read("index.html")).toContain("<title>Weather</title>");
    expect(read("index.html")).not.toContain("Minneapolis");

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

    // Explainer edge cases & null safety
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
