# Repository Engineering Standards (`AGENTS.md`)

**Weather** (`weather.apadgett.com`) is a SolidJS 2.0 + Hono meteorological web app running natively on **Cloudflare Workers** (`@cloudflare/vite-plugin` + `wrangler`), styled with `@apadgett/design` `v2.0.0` (`data-accent="cerulean"`).

See [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the layer map and [`docs/adr/0001-layered-weather-providers.md`](./docs/adr/0001-layered-weather-providers.md) for boundary decisions.

## Hard Invariants (Mechanically Enforced)
- **Strict Acyclic DAG (`.dependency-cruiser.cjs`):**
  - `src/lib/types/` is leaf-only; `src/lib/` never imports upward into `components/`, `services/`, `providers/`, `app/`, or `server/`.
  - `src/services/domain/` is 100% pure (zero `fetch()`, zero `process.env`, zero wall-clock `new Date()`, zero `providers/` or `services/application/` imports).
  - `src/providers/` depends only downward on `services/domain/` and `lib/` — never `services/application/`, `components/`, `app/`, or `server/`.
  - `src/components/` never imports `providers/`, `services/application/`, `app/`, or `server/`.
- **Workers-Native Runtime (`c.env`):** Worker-bundled `src/` checks against `tsconfig.json` (`@cloudflare/workers-types` + `vite/client`, zero `node:*` imports via Biome `noNodejsModules`). Pass Cloudflare bindings (`c.env`, `AI_RATE_LIMITER`, `TELEMETRY_RATE_LIMITER`) explicitly without mutating `process.env` per request. Node-only test/build code (`tests/`, `vite.config.ts`) checks against `tsconfig.node.json`.
- **Provider Reliability & Data Integrity:** Every external adapter in `src/providers/` and tile proxy must set `AbortSignal.timeout(...)` and validate upstream responses with `zod`; NWS calls must send `getNwsUserAgent()` (enforced by `tests/invariants/architecture.test.ts`). Never coerce missing values to `0`, and degrade gracefully per source.
- **Security & Privacy:** Never commit `.env`, `.env.*`, or `.dev.vars`. Validate all coordinates/station/office inputs with `zod`, enforce same-origin anti-hotlink protection on `/api/tiles/basemap/*`, assemble AI snapshots strictly server-side, construct Leaflet tooltips via DOM `textContent` (never raw HTML strings), and keep baseline security headers + HTML CSP in `src/server/app.ts` and `src/server/worker.ts`.
- **SolidJS 2.0, Design System & Copy Restraint:** Follow `node_modules/@apadgett/design/DESIGN.md` and the bundled `copy-restraint` skill (`.agents/skills.json`): apply the End-User Value Test to every visible label, never destructure props, use 2-arg `createEffect(compute, apply)` (zero Solid 1.x `onCleanup`), structured `class={[...]}` arrays (`eslint-plugin-solid`), max 1 tonal containment level, `>=44px` mobile touch targets, `16px` mobile inputs, `>=12px` SVG chart text, `<Skeleton>` loaders, and `motion-reduce:animate-none` on spinners. Emit `theme-init.js` via `themeInitPlugin` from `@apadgett/design/vite` (enforced by `tests/invariants/design.test.ts`).
- **Modularity & Hygiene:** Keep `src/**/*.{ts,tsx,css}` `<= 400` logical lines target / `<= 750` hard ceiling (`padgett-check`), zero unused exports (`knip`), and offline-only tests (never hit live weather APIs in `vitest`).

## Required Verification (Node 24 per `.node-version`)
Run one command before committing or opening a PR:
- Inner loop: `npm run verify:fast` (`lint`, `lint:solid`, `typecheck`, `check:standards`, `check:dead-code`, `check:deps`, `test`)
- Pre-PR / CI parity: `npm run verify` (`verify:fast` + `cf:dry-run`)
