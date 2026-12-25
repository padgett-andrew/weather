# Architecture (`weather.apadgett.com`)

## Runtime Topology
- **Cloudflare Workers (`src/server/worker.ts`):** Serves static SPA assets via `env.ASSETS` (`dist/client`) and routes `/api/*` through Hono (`src/server/app.ts`), passing typed `WeatherWorkerEnv` bindings (`c.env`, `AI_RATE_LIMITER`, `TELEMETRY_RATE_LIMITER`) without mutating `process.env` and propagating `ctx.waitUntil` for asynchronous Cloudflare Cache API (`caches.default`) SWR writes.
- **Client SPA (`src/main.tsx`):** Mounts SolidJS 2.0 (`DashboardClient`) wrapped in `ThemeProvider` and `TempUnitProvider`, consuming `@apadgett/design` `v2.0.0` (`data-accent="cerulean"`, Vite `themeInitPlugin`, composable monotone-spline SVG charts) and lazily loading `leaflet` (`RadarMapInner.tsx`).

## Strict Layered DAG
Mechanically enforced by [`.dependency-cruiser.cjs`](./.dependency-cruiser.cjs) and [`tests/invariants/architecture.test.ts`](./tests/invariants/architecture.test.ts):

```text
src/server/ & src/app/api/          HTTP adapters, shared http-guards, Zod validation, Cache-Control & security headers
        │
        ├──▶ src/services/application/   Server-side I/O orchestration (weather-loaders, secondary-weather-loaders, server-snapshot, server-cache)
        │             │
        │             ├──▶ src/providers/       External API adapters (NWS, Open-Meteo, WPC, IEM/SPC, ACIS, Gemini)
        │             │           │
        │             ▼           ▼
        └──▶ src/services/domain/        Pure deterministic meteorology, sky mood, parsers, formatters, AI snapshot builder
                      │
                      ▼
              src/lib/types/ & src/lib/config/   Leaf domain types, API DTOs, Zod location schemas, client controllers

src/main.tsx ──▶ src/components/ ──▶ src/services/domain/ & src/lib/
```

## Key Subsystems
- **Leaf Types (`src/lib/types/`):** `weather.ts` defines all domain value types (including AQI & location previews) with zero upward imports; `dashboard.ts` composes API response contracts and pure timestamp helpers.
- **Pure Domain (`src/services/domain/`):** Unit conversions (`units.ts`), local-timezone rolling windows (`time-window.ts`), atmospheric sky mood & calm-day synthesis (`sky-mood.ts`), ensemble percentiles (`ensemble-stats.ts`), PoP deconstruction (`pop-deconstruct.ts`), winter thermal/SLR/refreeze modeling (`winter-metrics.ts`), nuance synthesis (`nuance-synthesis.ts`), storm briefings (`storm-briefing.ts`), AFD/ACIS/convective parsers, and server-side AI snapshot formatting (`ai-context.ts`). Zero network I/O, `process.env`, or wall-clock `new Date()`.
- **External Providers (`src/providers/`):** Isolated adapters (`http.ts`, `nws/`, `open-meteo/` incl. batched deterministic models, AQI, global geocoding, batch previews, `wpc/` with conditional `3×3` regional snow grid, `iem/`, `acis/`, `gemini/`) with explicit `AbortSignal.timeout(...)`, defensive `zod` parsing, and NWS `User-Agent` identification.
- **Application Orchestration (`src/services/application/`):**
  - `server-cache.ts`: Two-tier LRU + Cloudflare Edge Cache API with stale-while-revalidate (`waitUntil`), single-flight coalescing, and automatic bypass in tests.
  - `weather-loaders.ts`, `secondary-weather-loaders.ts`, & `server-snapshot.ts`: Shared normalized caches (`obs:stations:v2:*`, `loc-resolve:v2:*`), global Open-Meteo fallback outside NWS coverage, winter-gated WPC queries, and server-assembled AI briefings.
- **Shared HTTP Guards (`src/server/http-guards.ts`):** Bounded JSON streaming body parser, Workers `ratelimits` + local sliding-window limiter, `cf-connecting-ip` client keying, and same-origin basemap tile anti-hotlink validation.
- **Partial-Failure Resilience:** Independent providers settle via `Promise.allSettled`; degraded sources surface explicitly in `degradedSources` without blocking healthy panels.

## Verification & Invariants
- `tests/invariants/architecture.test.ts`: Provider timeouts, NWS `User-Agent`, pure domain isolation, leaf types.
- `tests/invariants/security.test.ts`: Security headers, HTML cache control, multi-city end-to-end API safety.
- `tests/invariants/design.test.ts`: `@apadgett/design` v2.0 compliance, WCAG contrast matrix, chart contracts, skeletons, motion, touch targets, and anti-clutter restraint.
- Decisions: [`docs/adr/0001-layered-weather-providers.md`](./docs/adr/0001-layered-weather-providers.md).
