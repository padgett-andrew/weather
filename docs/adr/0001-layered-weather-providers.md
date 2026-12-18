# ADR 0001: Layered Weather Providers, Leaf Types, and Runtime Separation

- **Status:** Accepted
- **Date:** 2026-12-18

## Context
As the weather dashboard grew across five external upstream APIs (NWS, Open-Meteo, IEM/SPC, ACIS, Gemini), SolidJS 2.0 charts, and a dual Cloudflare Workers / Node 24 runtime, three structural drift patterns emerged:
1. Bidirectional coupling between `src/providers/` and `src/services/` (`providers` called unit/parser helpers in `services`, while `services/server-snapshot.ts` orchestrated `providers` and `services/nuance-synthesis.ts` imported provider DTO types).
2. Upward type imports in `src/lib/types/dashboard.ts` and `src/lib/explainers.ts` (reaching into `providers/`, `services/`, and `components/`), plus UI components (`RadarMap`, `AlertBanner`, `LocationSheet`) importing types and formatters directly from `providers/`.
3. A single `tsconfig.json` including global `"node"` types across Worker-bundled source files, masking accidental Node-only API usage.

## Decision
1. **Separate pure domain logic from I/O orchestration:**
   - `src/services/domain/` holds strictly pure, deterministic meteorological math, parsing, formatting, and AI prompt/snapshot builders (zero `fetch`, zero `process.env`, zero provider imports).
   - `src/services/application/` holds server-side caching (`server-cache.ts`), shared cached loaders (`weather-loaders.ts`), and server-side AI snapshot assembly (`server-snapshot.ts`).
2. **Establish leaf domain types (`src/lib/types/`):**
   - `src/lib/types/weather.ts` owns all shared domain value interfaces with zero internal imports outside `src/lib/types/`.
   - `src/lib/types/dashboard.ts` composes API response interfaces strictly from `./weather`.
   - Convective/radar formatters live in `src/services/domain/convective-format.ts` so UI components never import from `src/providers/`.
3. **Split Worker vs. Node TypeScript configs:**
   - `tsconfig.json` extends `@apadgett/standards/tsconfig/solid` with `types: ["@cloudflare/workers-types"]` and excludes `src/server/node.ts`, `tests/`, and `vite.config.ts`.
   - `tsconfig.node.json` typechecks Node entrypoints, tests, and Vite config with `types: ["node", "@cloudflare/workers-types"]`.
4. **Enforce mechanically:**
   - `.dependency-cruiser.cjs` (via `@apadgett/standards/depcruise`) enforces all layer rules and zero cycles.
   - `biome.json` extends `@apadgett/standards/configs/{base,worker}` (`noNodejsModules`, complexity/length budgets, formatting).
   - `eslint.config.mjs` enforces SolidJS 2.0 rules (`eslint-plugin-solid`).
   - `tests/invariants/architecture.test.ts` enforces provider `AbortSignal.timeout`, NWS `User-Agent`, pure domain isolation, and leaf type integrity.

## Consequences
- Every dependency flows strictly downward along an acyclic DAG with zero circular dependencies.
- Pure domain calculations remain trivially unit-testable offline without mocks.
- Worker bundle compatibility is guaranteed at lint and typecheck time before `wrangler deploy --dry-run`.
