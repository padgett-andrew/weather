# Repository Engineering Standards (`AGENTS.md`)

This file defines non-negotiable maintainability, modularity, reliability, and safety standards for coding agents working in this repository.

## 1. File Size & Modularity Limits
- **Target size**: Keep `src/**/*.{ts,tsx,css}` files under **400 lines**.
- **Hard ceiling**: **500 lines** per file in `src/`.
  - Enforce this automatically via `npm run check:sizes` in CI from day one (no legacy exceptions).
  - Never add code to a file that pushes it over 500 lines — split it into focused, single-responsibility modules first (using a thin barrel file if needed to preserve imports).
- **UI modules**: Split CSS, charts/visualizations, map layers, and client components into focused feature files under `src/components/` rather than monolithic components or template literals.

## 2. Layering & Single Responsibility
- **Routes (`src/app/api/**/route.ts`) & Server (`src/server/`)**: Thin Web-standard `Response` HTTP adapters wired into Hono (`src/server/app.ts`, deployed via `src/server/worker.ts` on Cloudflare Workers and `src/server/node.ts` in Docker) — validate inputs with `zod` (lat/lon bounds, allowlisted models/stations), call `src/services/` or `src/providers/`, set appropriate `Cache-Control` headers, and return JSON. Do not put meteorological math, ensemble aggregation, or upstream payload parsing in route handlers.
- **Providers (`src/providers/`)**: Isolate each external weather API in its own adapter module (e.g., `open-meteo/`, `nws/`, `iem/`, `synoptic/`):
  - Every upstream request must set an explicit timeout (`AbortSignal.timeout`) and, where required (e.g., `api.weather.gov`), an identifying `User-Agent` header.
  - Validate/normalize upstream responses defensively (`zod` or strict parsers) so upstream schema quirks fail gracefully.
  - Design for **partial failure**: if one source (e.g., IEM or Synoptic) is unavailable, other sources (NWS, Open-Meteo) must still render with a clear degraded-source indicator.
- **Services (`src/services/`)**: Pure, deterministic domain logic separated from network/storage I/O so it is unit-testable without live APIs (e.g., ensemble percentile & agreement math, PoP deconstruction, snow-to-liquid ratio / thermal analysis, run-to-run trend deltas, AFD section parsing).
- **Data Integrity**: Never silently coerce missing upstream values to `0`. Explicitly distinguish `0` (e.g., `0` mm precipitation or `0 °C` freezing level) from `null` / unavailable, and always preserve model run timestamps (`initTime`, `validTime`, `fetchedAt`) and explicit units (`°F`/`°C`, `in`/`mm`, `kt`/`mph`, UTC vs. local time).

## 3. Caching, Performance & Runtime Compatibility
- **Upstream caching**: Cache external weather API responses with source-appropriate TTLs (e.g., 3–5 min for observations/alerts/radar, 15–30 min for NWP models/ensembles/AFDs) to respect free-tier rate limits and keep responses fast. On Cloudflare Workers, rely on HTTP `Cache-Control` headers (`s-maxage`, `stale-while-revalidate`) and/or Cloudflare's Cache API (`caches.default`) rather than ephemeral module-level in-memory `Map`s alone.
- **Concurrency**: Fetch independent upstream providers and client endpoints concurrently (`Promise.allSettled`) rather than in serial waterfalls.
- **Cloudflare Workers, SolidJS 2.0 & Design System compatibility**:
  - Keep Worker-bundled code (`src/`, excluding `src/server/node.ts`) free of Node-only APIs (`fs`, `child_process`, native binaries, etc.); place CLI/CI helper scripts in top-level `scripts/`.
  - Lazily load browser-only libraries (e.g., `leaflet`) via Solid `lazy()` (`RadarMapInner.tsx`) to keep the initial client bundle small.
  - Follow SolidJS 2.0 rules: never destructure props, use `createEffect(compute, apply)`, `<Errored>` / `<Loading>` boundaries, and string ARIA booleans (`"true"` / `"false"`).
  - Consume design tokens, self-hosted fonts, `theme-init.js`, chart utilities (`createChartWidth`, `createChartTouchScrub`, `computeXTickIndices`, `formatChartTick`, `computeChartLeftPad`), and shared UI primitives (`Sheet`, `Badge`, `Card`, `ThemeProvider`) from [`@apadgett/design`](https://github.com/padgett-andrew/padgett-design) (`data-accent="cerulean"` on `<html>`). Follow `node_modules/@apadgett/design/DESIGN.md` for all UI work: minimal-border tonal hierarchy (`.tonal-panel` / `.tonal-tile`, max 1 containment level—never stack nested borders), `>=44px` mobile touch targets + `16px` mobile inputs, `.scroll-strip` / `.bleed-mobile` on `<640px`, and open-canvas 1:1 `ResizeObserver` SVG charts (`>=12px` axis labels, `touch-pan-y`, fixed-height scrub readouts). Never duplicate base sanctuary tokens or shared chart/UI primitives locally—update `@apadgett/design` and bump its tag in `package.json`.
  - Reuse per-request storage/DB connections if persistence is added later.

## 4. Security & Environment Hygiene
- Never commit `.env`, `.env.*`, or `.dev.vars` files (only `.env.example` templates).
- Validate all user-supplied inputs (coordinates, station IDs, model names) against strict schemas/allowlists. Never proxy arbitrary external URLs (SSRF prevention).
- Include baseline security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`) in `src/server/app.ts` and `src/server/worker.ts`. If a Content-Security-Policy is added later, explicitly allowlist radar and basemap tile hosts (e.g., `mesonet.agron.iastate.edu`) in `img-src`.
- Apply rate limiting via Cloudflare WAF / Worker Rate Limiting rules on any public or LLM-backed endpoints rather than in-memory counters.

## 5. Testing & Required Verification Before Completing Work
- Write unit tests in `tests/` for pure meteorological/statistical logic, parsers (e.g., NWS AFD, ensemble percentiles), and route handlers using saved JSON/text fixtures. **Never depend on live external weather APIs in automated tests.**
- Run and pass all configured checks before reporting a task complete (Node 24 per `.node-version`; automated via `.github/workflows/ci-cd.yml` calling `padgett-andrew/workflows@v1`):
  1. `npm run lint` (`biome lint --diagnostic-level=error`)
  2. `npm run typecheck`
  3. `npm run check:sizes`
  4. `npm test`
  5. `npm run cf:dry-run` (build + Cloudflare Workers dry-run whenever routes, config, or bundled code changes)
