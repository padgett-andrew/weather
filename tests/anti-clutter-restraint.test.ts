import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocationConfig, MetroStation } from "@/lib/config/locations";
import * as explainers from "@/lib/explainers";
import type * as Api from "@/lib/types/dashboard";
import { formatSpcCategory, hasSpcOutlookPolygons } from "@/providers/iem/client";
import { createWeatherApiApp } from "@/server/app";
import * as aiCtx from "@/services/ai-context";
import { buildPercentileBand, type WindowAgreementSummary } from "@/services/ensemble-stats";
import { buildWeatherNuanceSnapshot, describeDewPointComfort } from "@/services/nuance-synthesis";
import { deconstructPop } from "@/services/pop-deconstruct";
import { analyzeWinterReality, shouldShowThermalProfile } from "@/services/winter-metrics";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
const comp = (name: string) => read(`src/components/${name}.tsx`);
type Pat = string | RegExp;
const hit = (s: string, x: Pat) => (typeof x === "string" ? s.includes(x) : x.test(s));
const has = (s: string, ...xs: Pat[]) => expect(xs.filter((x) => !hit(s, x))).toEqual([]);
const lacks = (s: string, ...xs: Pat[]) => expect(xs.filter((x) => hit(s, x))).toEqual([]);
const walkTsx = (sub: string) => {
  const files = fs.readdirSync(path.join(root, sub), { recursive: true, encoding: "utf8" });
  return files.filter((f) => f.endsWith(".tsx")).sort();
};
const PILL_RE =
  /<(?:span|div|p)\b[^>]*\b(?:rounded-full[^>]*\b(?:px|py)-|(?:px|py)-[^>]*\brounded-full|class=["'`{][^>]*\bpill\b)/;
const ANY_PILL_RE = new RegExp(`<Badge\\b|${PILL_RE.source}`);

const ISO = "2026-12-15T12:00:00Z";
const DEN_GEO = { lat: 39.7392, lon: -104.9903, timezone: "America/Denver" };
const META0 = { degradedSources: [] as string[], fetchedAt: ISO };
const NONE = { observations: null, forecast: null, ensemble: null, models: null, climate: null };
const AI0 = { observations: null, ensemble: null, models: null, afd: null, convective: null };
const NULL_AFD = { shortTerm: null, longTerm: null, discussion: null, aviation: null };
const DEN_A = { id: "denver-co", name: "Denver", state: "CO", nwsOffice: "BOU" };
const DEN_B = { ...DEN_GEO, nwsGridX: 62, nwsGridY: 60, nexradSite: "KFTG" };
const S1: MetroStation = { id: "KDEN", name: "Denver", lat: 39.86, lon: -104.67, role: "primary" };
const S2: MetroStation = { id: "KAPA", name: "APA", lat: 39.57, lon: -104.85, role: "reliever" };
const DENVER: LocationConfig = { ...DEN_A, ...DEN_B, stations: [S1, S2] };

function win(pct: number | null, p50: number | null, p90: number | null): WindowAgreementSummary {
  const wet = pct ?? 0;
  const b = { hours: 24, totalMembers: 100, validMembers: pct === null ? 0 : 100, wetMembers: wet };
  const c = { p10: p50, p50, p90, min: p50, max: p90, validMembers: wet };
  const qpfIn = buildPercentileBand(pct === null ? [] : [0, 0, p50 ?? 0]);
  const s = { snowIn: buildPercentileBand([0]), conditionalSnowIn: buildPercentileBand([]) };
  return { ...b, agreementPct: pct, qpfIn, conditionalQpfIn: c, ...s };
}
const ens = (h24: WindowAgreementSummary): Api.EnsembleApiResponse => {
  const modelCounts = { gfs_seamless: 30, ecmwf_ifs025: 50, icon_seamless: 20 };
  const windows = { h24, h48: h24, h72: h24 };
  return { ...DEN_GEO, ...META0, totalMembers: 100, modelCounts, windows, hourly: [] };
};
const drySnap = () => buildWeatherNuanceSnapshot({ ...NONE, ensemble: ens(win(0, null, null)) });
const ensExp = (p10: number | null, p50: number | null, p90: number | null, totalMembers = 100) =>
  explainers.buildEnsembleSpreadExplainer({ totalMembers, p10, p50, p90 }).currentReading;
type PopOpt = { r?: number[]; sh?: number[]; c?: number[]; p?: number[]; snow?: boolean };
function pop(a: number | null, b: number | null, c: number | null, o: PopOpt = {}) {
  const pressureMslHpa = o.p ?? [1014, 1013, 1012, 1011, 1010, 1009, 1008];
  const x = { rainMm: o.r ?? [4, 5], showersMm: o.sh ?? [0, 0], capeJKg: o.c ?? [0, 0] };
  return deconstructPop({ window24h: win(a, b, c), ...x, pressureMslHpa, snowLikely: o.snow });
}
function winter(t2m: number[], t850: number[], fzl: number[], pMm: number[], snowCm: number[]) {
  const times = t2m.map((_, i) => `2026-12-01T${12 + i}:00`);
  const t = { times, temp2mC: t2m, temp850C: t850, freezingLevelM: fzl };
  return analyzeWinterReality({ ...t, precipMm: pMm, snowfallCm: snowCm });
}
const afd = (o: string, k: string): Api.AfdApiResponse => {
  const m = { productId: o, issuingOffice: o, issuedAt: ISO, forecaster: o };
  return { ...META0, afd: { ...NULL_AFD, ...m, keyMessages: k, sections: [], rawText: k } };
};
const spcGeo = (LABEL: string, poly = true) => {
  const coords = [[[-94, 44], [-93, 44], [-93, 45], [-94, 44]]];
  const geometry = poly ? { type: "Polygon", coordinates: coords } : null;
  return { type: "FeatureCollection", features: [{ type: "Feature", geometry, properties: { LABEL } }] };
};
const SEC_H = ["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy"];
const expectSec = (r: Response) =>
  expect(SEC_H.map((k) => r.headers.get(k))).toEqual(["nosniff", "DENY", "same-origin"]);

describe("Tier 1 — Feature Coverage (F15 & F16)", () => {
  it("WX-T1-1 (F15): TodayHeroCard omits regime & ±5° vs normal badges", () => {
    const hero = comp("TodayHeroCard");
    lacks(hero, ANY_PILL_RE, "vs normal", "notableDeparture");
    has(hero, "staleObservedAt");
    has(read("src/services/nuance-synthesis.ts"), "climateDepartureF");
  });
  it("WX-T1-2 (F15): active precip regime folds naturally into headlines", () => {
    const rs = [pop(75, 0.5, 0.85).headline, pop(75, 0.5, 0.85, { snow: true }).headline];
    const st = pop(70, 0.6, 1.3, { r: [0, 0.5], sh: [2, 8], c: [900, 1500] }).headline;
    const pu = pop(30, 0.1, 0.18, { r: [0], sh: [3], c: [400], p: [1014, 1014] }).headline;
    const sn = buildWeatherNuanceSnapshot({ ...NONE, ensemble: ens(win(75, 0.5, 0.85)) });
    expect([...rs, st]).toEqual(["Steady rain likely", "Steady snow likely", "Storms likely"]);
    expect([pu, sn.decisionHeadline]).toEqual(["Pop-up showers possible", "Steady rain likely"]);
    expect([...rs, st, pu].join(" ").toLowerCase()).not.toContain("precip");
  });
  it("WX-T1-3 (F15): TodayHeroCard drops 9.5px 'Wet models' for 'Precip'", () => {
    const hero = comp("TodayHeroCard");
    lacks(hero, "text-[9.5px]", "Wet models");
    has(hero, '<span class="text-[11px] font-medium text-muted">Precip</span>');
  });
  it("WX-T1-4 (F15): nuance-synthesis removes dead DeterministicBriefingBullet & bullets", () => {
    lacks(read("src/services/nuance-synthesis.ts"), "DeterministicBriefingBullet");
    expect("bullets" in drySnap()).toBe(false);
  });
  it("WX-T1-5 (F15): dry hero suppresses filler & replaces dry tile with Sunset", () => {
    const dry = drySnap();
    expect([dry.decisionHeadline, dry.decisionDetail]).toEqual(["Dry next 24 hours", ""]);
    has(comp("TodayHeroCard"), "<Show when={detailText()}>", 'label="Sunset"');
    lacks(read("src/services/pop-deconstruct.ts"), "Every forecast model stays dry.");
  });
  it("WX-T1-6 (F16): MetroStrip omits hPa/Gauge & header badges, promotes stationName", () => {
    const metro = comp("MetroStrip");
    lacks(metro, "pressureHpa", "hPa", "Gauge", "° spread", "offline</Badge>");
    expect(metro).toMatch(
      /<Show\s+when=\{humanName\(\)\}(?:(?!<\/Show>)[\s\S])*?font-semibold text-text[^>]*>\s*\{(?:name|humanName)\(\)\}[\s\S]*?<Show\s+when=\{humanName\(\)\}>\s*<p\b[^>]*text-muted[^>]*>\s*\{obs\.stationId\}/
    );
    has(comp("DashboardClient"), "stations={activeLocation().stations}");
  });
  it("WX-T1-7 (F16): SPC English labels; RadarMap uses 'Radar', 'Outlook', plain .num", () => {
    const spc = ["TSTM", "MRGL", "SLGT", "ENH", "MDT", "HIGH"].map(formatSpcCategory);
    expect(spc.slice(0, 3)).toEqual(["Thunderstorm Risk", "Marginal Risk", "Slight Risk"]);
    expect(spc.slice(3)).toEqual(["Enhanced Risk", "Moderate Risk", "High Risk"]);
    const radar = comp("RadarMap");
    lacks(radar, ANY_PILL_RE, "SPC Day 1:", 'label="SPC"', "{props.location.nexradSite} Radar");
    has(
      radar,
      'label="Outlook"',
      /<span class="num(?![^"]*(?:rounded-|bg-|px-|border))[^"]*">\s*\{activeFrame\(\)\?\.label/,
      /const (\w+) = \(\) => formatSpcCategory\(props\.convective\?\.spcDay1Category\);[\s\S]*?<Show when=\{\1\(\)\}>\s*\{\((\w+)\) => \((?:(?!<\/Show>)[\s\S])*?Storm Outlook: <strong[^>]*>\{\2\(\)\}<\/strong>/
    );
    expect(comp("RadarMapInner")).toMatch(
      /onEachFeature:(?:(?!\},)[\s\S])*?const (\w+) = formatSpcCategory\(label\) \?\? formatSpcCategory\(label2\);\s*if \(\1\) \{\s*lyr\.bindTooltip\(`Storm Outlook: \$\{\1\}`\);/
    );
  });
  it("WX-T1-8 (F16): EnsembleChart collapses dry 72h, guards validMembers, inlines band", () => {
    const c = comp("EnsembleChart");
    has(c, "b.validMembers > 0", "Dry across models over the next 72 hours.", "formatBandIn");
    has(c, "Ensemble chart unavailable.");
    lacks(c, ANY_PILL_RE, "P10", "P50", "P90");
    expect(c).toMatch(
      /<span>\s*Low\s+<strong[\s\S]*?<span aria-hidden="true">·<\/span>\s*<span>\s*Median[\s\S]*?<span aria-hidden="true">·<\/span>\s*<span>\s*High/
    );
    expect(ensExp(0, 0, 0)).toBe("Dry next 72h");
    expect(ensExp(0.1, 0.4, 0.9)).toBe('72h Low 0.1" · Median 0.4" · High 0.9"');
  });
  it("WX-T1-9 (F16): ModelComparison uses 'Dry' for 0.00\" & CAPE >= 500 J/kg", () => {
    const mc = comp("ModelComparison");
    has(mc, 'if (qpfIn < 0.005) return "Dry";', "{formatModelQpf(m.qpf24hIn)}");
    has(mc, "{formatModelQpf(m.qpf48hIn)}", "(m.peakCape24hJKg ?? 0) >= 500", "CAPE (J/kg)");
  });
  it("WX-T1-10 (F16): ForecastDaySummary uses 'Clouds' and bare percentage", () => {
    const s = comp("ForecastDaySummary");
    has(s, 'label="Clouds"', "`$" + "{props.day.cloudCoverMeanPct}%`");
    lacks(s, 'label="Sky"', "% clouds");
  });
  it("WX-T1-11 (F16): index.html, ai-context, explainers & panels drop clutter & eyebrows", () => {
    const html = read("index.html");
    has(html, "<title>Weather</title>");
    lacks(html, "Minneapolis");
    const ai = read("src/services/ai-context.ts");
    has(ai, "[LOCAL METARs]", "[NWS $" + "{afdOffice} AFD]");
    lacks(ai, "[TWIN CITIES METARs]", "[NWS MPX AFD]");
    lacks(read("src/lib/explainers.ts"), "perturbed");
    const ps = "LocationSheet RadarMap AiInterpreter ExplainerSheet ModelComparison".split(" ");
    expect(ps.filter((f) => /uppercase\s+tracking-wid/.test(comp(f)))).toEqual([]);
  });
});

describe("Tier 2 — Boundary & Corner Cases (F15 & F16)", () => {
  const FZ = winter([-1.7, -1.7], [1.0, 1.0], [900, 900], [4, 4], [0, 0]);
  const RN = winter([5.5, 5.5], [1.2, 1.2], [1200, 1200], [4, 4], [0, 0]);
  it("WX-T2-1 (F15): dry boundary 0/10/14 stays dry without filler; 15 turns wet", () => {
    const want = "dry-high-confidence|Dry next 24 hours|";
    const dry = [0, 10, 14].map((p) => pop(p, 0, 0, { r: [0, 0], p: [1020, 1020] }));
    expect(dry.map((r) => `${r.storyType}|${r.headline}|${r.detail}`)).toEqual([want, want, want]);
    expect(pop(15, 0.08, 0.12, { r: [1, 1] }).storyType).toBe("light-scattered-cells");
  });
  it("WX-T2-2 (F15): 30% boom-or-bust keeps range; 65% convective vs stratiform differ", () => {
    const b = pop(30, 0.5, 0.9);
    expect([b.storyType, b.detail.includes('0.50"–0.90"')]).toEqual(["boom-or-bust-miss", true]);
    const conv = pop(65, 0.5, 1.1, { r: [0], sh: [7], c: [1400] }).headline;
    expect([conv, pop(65, 0.5, 0.8).headline]).toEqual(["Storms likely", "Steady rain likely"]);
  });
  it("WX-T2-3 (F15): strict null vs 0 distinction in PoP, dew point & ensemble", () => {
    const unk = pop(null, null, null, { r: [], sh: [], c: [], p: [] });
    expect([unk.storyType, unk.headline]).toEqual(["uncertain", "Outlook unavailable"]);
    expect(pop(0, null, null, { r: [0] }).storyType).toBe("dry-high-confidence");
    expect(describeDewPointComfort(null, 50)).toMatchObject({ dewpointF: null, label: "" });
    expect(describeDewPointComfort(0, 50)).toMatchObject({ dewpointF: 0, label: "Very dry" });
    expect(ensExp(null, null, null, 0)).toBeUndefined();
  });
  it("WX-T2-4 (F15): snow, freezing-rain & cold all-rain keep accurate headlines", () => {
    const m0 = { ...DEN_GEO, ...META0, times: [], models: [], primarySeries: null };
    const ensemble = ens(win(80, 0.5, 0.8));
    const head = (winter: ReturnType<typeof analyzeWinterReality>) =>
      buildWeatherNuanceSnapshot({ ...NONE, ensemble, models: { ...m0, winter } }).decisionHeadline;
    expect(head(winter([-5, -5], [-10, -10], [0, 0], [3, 3], [3, 3]))).toBe("Steady snow likely");
    expect([head(FZ), head(RN)]).toEqual(["Freezing rain likely", "Steady rain likely"]);
  });
  it("WX-T2-5 (F15): TodayHeroCard keeps loading Skeleton & reduced-motion guard", () => {
    const hero = comp("TodayHeroCard");
    has(hero, 'role="status" aria-label="Loading current conditions"', /<Skeleton\b/);
    has(hero, "transition-all duration-500 motion-reduce:transition-none");
  });
  it("WX-T2-6 (F16): formatSpcCategory & hasSpcOutlookPolygons handle edge inputs", () => {
    const empties = [..."NONE,NO THUNDERSTORMS,NO TSTM,NO SEVERE,,   ".split(","), null, undefined];
    expect(empties.map(formatSpcCategory).every((v) => v === null)).toBe(true);
    const mapped = ["slgt", " MRGL ", "TSTM", "HIGH"].map(formatSpcCategory);
    expect(mapped).toEqual(["Slight Risk", "Marginal Risk", "Thunderstorm Risk", "High Risk"]);
    const fn = hasSpcOutlookPolygons;
    expect([null, { type: "FeatureCollection", features: [] }].map(fn)).toEqual([false, false]);
    expect([spcGeo("NO SEVERE", false), spcGeo("SLGT")].map(fn)).toEqual([false, true]);
  });
  it("WX-T2-7 (F16): thermal gating hides dry cold, stops 7:1 SLR leak, hides null/none", () => {
    const dry = winter([-10, -10], [-14, -14], [0, 0], [0, 0], [0, 0]);
    const sn = winter([-5, -5], [-10, -10], [0, 0], [2.5, 2.5], [3, 3]);
    const rf = winter([3, -2, -5], [2, -4, -8], [1000, 100, 0], [4, 0, 0], [0, 0, 0]);
    expect([null, dry, sn, rf].map(shouldShowThermalProfile)).toEqual([false, false, true, true]);
    expect([dry.refreezeRisk, rf.refreezeRisk]).toEqual(["none", "high"]);
    expect([RN.estimatedSlr, FZ.estimatedSlr]).toEqual([null, null]);
    const wp = comp("WinterRealityPanel");
    has(wp, "<Show when={showSnowRatio()}>", "<Show when={showRefreeze()}>");
    expect(comp("DashboardClient")).toMatch(
      /<Show\s+when=\{shouldShowThermalProfile\(models\(\)\?\.winter \?\? null\)\}>(?:(?!<\/Show>)[\s\S])*?<WinterRealityPanel\b/
    );
  });
  it("WX-T2-8 (F16): ModelComparison enforces CAPE >= 500 & null '—' vs 0 'Dry'", () => {
    const mc = comp("ModelComparison");
    has(mc, "(m.peakCape24hJKg ?? 0) >= 500");
    expect(mc).toMatch(/if \(qpfIn === null\) return "—";\s*if \(qpfIn < 0\.005\) return "Dry";/);
    expect(mc.match(/<Show\s+when=\{hasCape\(\)\}>/g)).toHaveLength(2);
    expect(mc.match(/\{formatModelQpf\(m\.qpf24hIn\)\}/g)).toHaveLength(2);
    expect(mc).toMatch(
      /<Show\s+when=\{hasCape\(\)\}>(?:(?!<\/Show>)[\s\S])*?CAPE \(J\/kg\)[\s\S]*?<Show\s+when=\{hasCape\(\)\}>(?:(?!<\/Show>)[\s\S])*?m\.peakCape24hJKg !== null \? m\.peakCape24hJKg\.toLocaleString\(\) : "—"/
    );
  });
  it("WX-T2-9 (F16): degraded badges, alerts, all 8 Skeletons, and >= 12px SVG chart text", () => {
    expect(comp("MetroStrip")).toMatch(/<Badge\s+tone="amber"[^>]*>\s*Offline\s*<\/Badge>/);
    const mc = comp("ModelComparison");
    expect(mc.match(/<Badge\s+tone="amber"[^>]*>\s*N\/A\s*<\/Badge>/g)).toHaveLength(2);
    expect(comp("WinterRealityPanel")).toContain("<Badge tone={pt().tone}>{pt().label}</Badge>");
    const ab = comp("AlertBanner");
    has(ab, "temporarily unavailable.", "<For each={props.alerts}>", "<Show when={isOpen()}>");
    has(ab, 'aria-expanded={isOpen() ? "true" : "false"}', ">{alert.event}<", ">{alert.headline}<");
    has(ab, ">{alert.description}<", ">{alert.instruction}<");
    const l1 = "TodayHeroCard TenDayForecast MetroStrip EnsembleChart".split(" ");
    const l2 = "ModelComparison WinterRealityPanel AfdViewer RadarMap".split(" ");
    for (const f of [...l1, ...l2])
      has(comp(f), /<Skeleton\b/, /role="status"/, /aria-label="Loading [^"]+"/);
    const getTags = (f: string) => read(`src/components/${f}`).match(/<text\b[\s\S]*?>/g) ?? [];
    const tags = walkTsx("src/components").flatMap(getTags);
    const bad = tags.filter((t) => !(Number(/font-size="(\d+(?:\.\d+)?)"/.exec(t)?.[1]) >= 12));
    expect([tags.length >= 3, bad]).toEqual([true, []]);
  });
  it("WX-T2-10 (F16): LocationSheet hides single-city 'Saved locations'", () => {
    const s = comp("LocationSheet");
    has(s, "props.favorites.some((f) => f.id !== props.activeLocation.id)");
    has(s, "if (!active()) props.onSelectLocation(fav);");
    const re = /<Show\s+when=\{hasOtherFavorites\(\)\}>(?:(?!<\/Show>)[\s\S])*?Saved locations/;
    expect(s).toMatch(re);
  });
  it("WX-T2-11 (F16): Denver snapshot & prompts are location-agnostic; stations: [] -> unavailable", () => {
    const a = { ...AI0, location: DENVER, afd: afd("BOU", "Dry."), degradedSources: [] };
    const snap = aiCtx.buildMeteorologicalSnapshot(a);
    const texts = [aiCtx.METEOROLOGIST_SYSTEM_PROMPT, snap, aiCtx.buildBriefingPrompt(snap)];
    expect(texts.join(" ")).not.toMatch(/minneapolis|twin cities|nws mpx/i);
    has(snap, "LOCATION: Denver, CO (NWS BOU | NEXRAD KFTG | Primary: KDEN)", "[NWS BOU AFD]");
    has(snap, "[LOCAL METARs]: unavailable");
    const s0 = aiCtx.buildMeteorologicalSnapshot({ ...a, location: { ...DENVER, stations: [] } });
    has(s0, "Primary: unavailable");
    lacks(s0, "KMSP");
    const r1 = /function getLocationTarget\(\)[\s\S]*?lat:\s*props\.location\.lat[\s\S]*?lon:\s*props\.location\.lon[\s\S]*?office:\s*props\.location\.nwsOffice/;
    const r2 = /<AiInterpreter\b(?:(?!\/>)[\s\S])*?\blocation=\{activeLocation\(\)\}/;
    has(comp("AiInterpreter"), r1);
    lacks(comp("AiInterpreter"), "buildMeteorologicalSnapshot", "snapshotText");
    has(comp("DashboardClient"), r2);
  });
});

describe("Tier 3 — Cross-Feature Consistency (X-1 & X-7)", () => {
  it("X-1: forbidden-phrase, micro-label, and exact 4-Badge restraint sweep", () => {
    const compRels = walkTsx("src/components").map((f) => `src/components/${f}`);
    const b1 = ["Every forecast model stays dry.", "vs normal", "SPC Day 1:", "% clouds"];
    const b2 = ["perturbed", /Warm Midnight Sanctuary|Alabaster Linen/i, "Wet models"];
    const extras = ["src/lib/explainers.ts", "src/services/ai-context.ts", "index.html"];
    for (const rel of [...compRels, ...extras]) lacks(read(rel), ...b1, ...b2, "° spread");
    const badges: string[] = [];
    for (const rel of compRels) {
      const src = read(rel);
      expect(src, rel).not.toMatch(/\buppercase\b|text-\[(9\.5|10)px\]/);
      expect(src, rel).not.toMatch(PILL_RE);
      for (const _ of src.match(/<Badge\b/g) ?? []) badges.push(path.basename(rel));
    }
    const want = "MetroStrip.tsx,ModelComparison.tsx,ModelComparison.tsx,WinterRealityPanel.tsx";
    expect(badges.join(",")).toBe(want);
  });
  it("X-7: explainers & panels preserve null safety and omit hardcoded MPX", () => {
    expect(explainers.buildAfdExplainer("   ").title).toBe("NWS Discussion");
    const dp = explainers.buildDewPointExplainer({ dewpointF: null, comfortLabel: "" });
    const pA = { agreementPct: null, wetMembers: 0, validMembers: 0 };
    const pB = { conditionalP50In: null, conditionalP90In: null };
    const pp = explainers.buildPopRealityExplainer({ ...pA, ...pB });
    const th = explainers.buildThermalSlrExplainer({ pTypeLabel: "freezing-rain-risk", slr: null });
    expect([dp.currentReading, pp.currentReading]).toEqual([undefined, undefined]);
    expect(th.currentReading).toBe("Freezing Rain");
    lacks(comp("AfdViewer"), "MPX");
    has(comp("DashboardClient"), '<PanelErrorBoundary title="Radar">');
  });
});

describe("Tier 4 — Live Hono API Multi-City Walkthrough (W10: Denver, CO)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  it("W10: live Denver flow checks 0°F vs degraded null, SLGT, dry cold models & AI prompt", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-denver-key");
    vi.stubEnv("GEMINI_MODEL", "");
    let captured = "";
    const z2 = [0, 0];
    const n = { value: null };
    const bjc = { properties: { timestamp: ISO, temperature: n, dewpoint: n, windSpeed: n } };
    const json = (d: unknown) => Response.json(d);
    const lsr = (c: [number, number], city: string, state: string, typetext: string) => {
      const p1 = { typetext, magnitude: 62, unit: "MPH", city, county: city };
      const properties = { ...p1, state, valid: ISO };
      return { type: "Feature", geometry: { type: "Point", coordinates: c }, properties };
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const u = String(input);
      if (u.includes("/stations/KDEN/")) {
        const p1 = { timestamp: ISO, textDescription: "Clear", temperature: { value: -17.77 } };
        const windSpeed = { value: 0, unitCode: "wmoUnit:km_h-1" };
        return json({ properties: { ...p1, dewpoint: { value: -23.33 }, windSpeed } });
      }
      if (u.includes("/stations/KAPA/")) return new Response("Down", { status: 503 });
      if (u.includes("/stations/KBJC/")) return json(bjc);
      if (u.includes("alerts/active")) return json({ features: [] });
      if (u.includes("spcoutlook")) return json({ outlooks: [{ day: 1, threshold: "SLGT" }] });
      if (u.includes("day1otlk_cat")) return json(spcGeo("SLGT", true));
      if (u.includes("lsr.geojson")) {
        const den = lsr([-105.0, 39.75], "Denver", "CO", "TSTM WND GST");
        const msp = lsr([-93.26, 44.98], "Minneapolis", "MN", "SNOW");
        return json({ type: "FeatureCollection", features: [den, msp] });
      }
      if (u.includes("/points/39.7392,-104.9903")) {
        return json({
          properties: {
            cwa: "BOU",
            gridX: 62,
            gridY: 60,
            radarStation: "KFTG",
            timeZone: "America/Denver",
            observationStations: "https://api.weather.gov/gridpoints/BOU/62,60/stations",
            relativeLocation: { properties: { city: "Denver", state: "CO" } },
          },
        });
      }
      if (u.includes("/gridpoints/BOU/62,60/stations")) {
        return json({
          features: [
            { geometry: { coordinates: [-104.67, 39.86] }, properties: { stationIdentifier: "KDEN", name: "Denver Intl" } },
            { geometry: { coordinates: [-104.85, 39.57] }, properties: { stationIdentifier: "KAPA", name: "Centennial" } },
            { geometry: { coordinates: [-105.12, 39.91] }, properties: { stationIdentifier: "KBJC", name: "Rocky Mtn Metro" } },
          ],
        });
      }
      if (u.includes("/products/types/AFD/locations/BOU")) {
        return json({ "@graph": [{ "@id": "https://api.weather.gov/products/afd-bou-1", id: "afd-bou-1", issuanceTime: ISO }] });
      }
      if (u.includes("/products/afd-bou-1")) {
        return json({ id: "afd-bou-1", issuingOffice: "BOU", issuanceTime: ISO, productText: ".KEY MESSAGES...\nDry.\n&&" });
      }
      if (u.includes("api.open-meteo.com/v1/forecast")) {
        const h1 = { time: ["2026-12-15T12:00", "2026-12-15T13:00"], temperature_2m: [-10, -10] };
        const h2 = { temperature_850hPa: [-12, -12], freezing_level_height: z2 };
        const hourly = { ...h1, ...h2, precipitation: z2, snowfall: z2 };
        return json({ timezone: "America/Denver", hourly });
      }
      if (u.includes("generativelanguage.googleapis.com")) {
        captured = String(init?.body ?? "");
        const b1 = { bottomLine: "Cold and dry across Denver.", confidenceAndSpread: "All dry." };
        const b2 = { hazardsAndTiming: "Slight outlook; KAPA offline.", whatToWatch: "Lows." };
        const text = JSON.stringify({ ...b1, ...b2, suggestedQuestions: ["How cold?"] });
        return json({ candidates: [{ content: { parts: [{ text }] } }] });
      }
      return new Response("Not found", { status: 404 });
    });
    const app = createWeatherApiApp();
    const getOk = async <T>(p: string): Promise<T> => {
      const r = await app.request(p);
      expect(r.status).toBe(200);
      expectSec(r);
      return (await r.json()) as T;
    };
    const q = "lat=39.7392&lon=-104.9903";
    const obsUrl = `/api/weather/observations?${q}&stations=KDEN,KAPA,KBJC`;
    const obs = await getOk<Api.ObservationsApiResponse>(obsUrl);
    expect(obs.degradedSources.length).toBeGreaterThan(0);
    const [d, a, b] = obs.observations.map((o) => [o.stationId, o.status, o.tempF, o.dewpointF, o.windMph]);
    expect([obs.observations.length, d]).toEqual([3, ["KDEN", "ok", 0, -10, 0]]);
    expect(a).toEqual(["KAPA", "degraded", null, null, null]);
    expect(b).toEqual(["KBJC", "ok", null, null, null]);
    const conv = await getOk<Api.ConvectiveApiResponse>(`/api/weather/convective?${q}`);
    expect(formatSpcCategory(conv.spcDay1Category)).toBe("Slight Risk");
    expect(hasSpcOutlookPolygons(conv.spcDay1GeoJson)).toBe(true);
    expect(conv.localStormReports).toHaveLength(1);
    expect(conv.localStormReports[0]?.location).toContain("Denver");
    const m = await getOk<Api.ModelsApiResponse>(`/api/weather/models?${q}&tz=America/Denver`);
    expect(m.winter).toMatchObject({ dominantPType: "dry", estimatedSlr: null });
    expect(shouldShowThermalProfile(m.winter)).toBe(false);
    const body = JSON.stringify({
      mode: "briefing",
      lat: DENVER.lat,
      lon: DENVER.lon,
      office: "BOU",
      timezone: "America/Denver",
      stations: ["KDEN", "KAPA", "KBJC"],
    });
    const headers = { "Content-Type": "application/json" };
    const aiRes = await app.request("/api/weather/interpret", { method: "POST", headers, body });
    expect(aiRes.status).toBe(200);
    expect(aiRes.headers.get("Cache-Control")).toContain("s-maxage=900");
    expectSec(aiRes);
    const aiJson = (await aiRes.json()) as { briefing: { bottomLine: string } };
    expect(aiJson.briefing.bottomLine).toContain("Denver");
    has(captured, "LOCATION: Denver, CO", "[LOCAL METARs]", "[NWS BOU AFD]", "Temp 0°F");
    has(captured, "KAPA: degraded/unavailable", "KBJC: Temp unavailable, DP unavailable");
    expect(captured).not.toMatch(/minneapolis|twin cities|nws mpx/i);
  });
});
