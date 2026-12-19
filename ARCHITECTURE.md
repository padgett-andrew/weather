# Architecture (`weather.apadgett.com`)

## Runtime Topology
- **Primary (Cloudflare Workers):** `src/server/worker.ts` serves static SPA assets via `env.ASSETS` (`dist/client`) and routes `/api/*` through Hono (`src/server/app.ts`), propagating `ctx.waitUntil` for asynchronous Cloudflare Cache API (`caches.default`) SWR writes.
- **Fallback (Docker / Node 24):** `src/server/node.ts` mounts the same Hono API app alongside `@hono/node-server` static serving for local or self-hosted deployments.
- **Client SPA:** `src/main.tsx` mounts SolidJS 2.0 (`DashboardClient`) consuming `@apadgett/design` (`data-accent="cerulean"`) and lazily loading `leaflet` (`RadarMapInner.tsx`).

## Strict Layered DAG
Mechanically enforced by [`.dependency-cruiser.cjs`](./.dependency-cruiser.cjs) and [`tests/invariants/architecture.test.ts`](./tests/invariants/architecture.test.ts):

```text
src/server/ & src/app/api/          HTTP adapters, input validation (Zod), Cache-Control & security headers
        │
        ├──▶ src/services/application/   Server-side I/O orchestration (weather-loaders, server-snapshot, server-cache)
        │             │
        │             ├──▶ src/providers/       External API adapters (NWS, Open-Meteo, IEM/SPC, ACIS, Gemini)
        │             │           │
        │             ▼           ▼
        └──▶ src/services/domain/        Pure deterministic meteorology, parsers, formatters, AI snapshot builder
                      │
                      ▼
              src/lib/types/ & src/lib/config/   Leaf domain types, API DTOs, Zod location schemas, client controllers

src/main.tsx ──▶ src/components/ ──▶ src/services/domain/ & src/lib/
```

## Key Subsystems
- **Leaf Types (`src/lib/types/`):** `weather.ts` defines all domain value types with zero upward imports; `dashboard.ts` composes API response contracts and pure timestamp helpers.
- **Pure Domain (`src/services/domain/`):** Unit conversions (`units.ts`), local-timezone rolling windows (`time-window.ts`), ensemble percentiles (`ensemble-stats.ts`), PoP deconstruction (`pop-deconstruct.ts`), winter thermal/SLR/refreeze modeling (`winter-metrics.ts`), nuance synthesis (`nuance-synthesis.ts`), AFD/ACIS/convective parsers, and server-side AI snapshot formatting (`ai-context.ts`). Zero network I/O, `process.env`, or wall-clock `new Date()`.
- **External Providers (`src/providers/`):** Isolated adapters (`http.ts`, `nws/`, `open-meteo/`, `iem/`, `acis/`, `gemini/`) with explicit `AbortSignal.timeout(...)`, defensive `zod` parsing, and NWS `User-Agent` identification.
- **Application Orchestration (`src/services/application/`):**
  - `server-cache.ts`: Two-tier LRU + Cloudflare Edge Cache API with stale-while-revalidate (`waitUntil`), single-flight coalescing, and automatic bypass in tests.
  - `weather-loaders.ts` & `server-snapshot.ts`: Shared cached loaders and server-assembled AI briefings (preventing client snapshot spoofing).
- **Partial-Failure Resilience:** Independent providers settle via `Promise.allSettled`; degraded sources surface explicitly in `degradedSources` without blocking healthy panels.

## Verification & Invariants
- `tests/invariants/architecture.test.ts`: Provider timeouts, NWS `User-Agent`, pure domain isolation, leaf types.
- `tests/invariants/security.test.ts`: Security headers, HTML cache control, multi-city end-to-end API safety.
- `tests/invariants/design.test.ts`: Dynamic `@apadgett/design` version & `theme-init.js` sync, chart token parity, skeletons, motion, touch targets, and anti-clutter restraint.
- Decisions: [`docs/adr/0001-layered-weather-providers.md`](./docs/adr/0001-layered-weather-providers.md).
