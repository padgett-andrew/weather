# Weather (`weather.apadgett.com`)

A meteorological web app — defaulting to **Minneapolis, MN** (NWS `MPX`, NEXRAD `KMPX`, stations `KMSP`, `KMIC`, `KSTP`, `KFCM`) with dynamic US city search — that deconstructs consumer forecast simplifications into ensemble spread, thermal profiles, multi-model guidance, local NWS forecaster discussions, and server-grounded AI briefings.

Deployed on **Cloudflare Workers** at [`weather.apadgett.com`](https://weather.apadgett.com) with optional single-container Docker deployment.

## Features

- **Nearby METAR Observations & Alerts:** Live observations across primary and reliever metro stations with temperature spread (`ΔT`), peak gusts, and active NWS alerts.
- **PoP Deconstruction:** Separates ensemble member agreement (`%` of GEFS + ECMWF + ICON members with measurable precip) from conditional wet-member intensity (`P50` / `P90`), convective vs. stratiform signal (`CAPE`, `showers` vs. `rain`), and rolling 6-hour MSLP pressure trend.
- **NWS Area Forecast Discussion Reader:** Parsed tabs for `.KEY MESSAGES`, `.SHORT TERM`, `.LONG TERM`, `.AVIATION`, and raw text with forecaster signature.
- **72h Ensemble Spread (Low / Median / High):** Interactive SVG fan chart toggling between cumulative snowfall and liquid-equivalent QPF alongside hourly member agreement.
- **Winter Storm Thermal Profile:** Implied snow-to-liquid ratio (SLR), 850 hPa temperature vs. surface temperature profile with `32°F` (`0°C`) reference line, minimum freezing level, rain/snow/freezing-rain risk, and 12-hour black-ice refreeze alerts.
- **Interactive NEXRAD Radar & Convective Map:** 50-minute animated NOAA MRMS base reflectivity loop (with automatic multi-source failover), SPC Day 1 convective outlook polygons, active NWS alert polygons, and recent NWS Local Storm Reports.
- **Multi-Model Comparison:** Side-by-side table and full-resolution hourly overlay chart for NOAA NBM, NOAA HRRR, GFS, ECMWF IFS, and ICON.
- **Server-Grounded AI Forecast Briefing & Q&A:** `POST /api/weather/interpret` assembles live weather snapshots strictly server-side from cached providers, caches briefings for 15 minutes per location, and enforces strict input and rate bounds on interactive Q&A.
- **Edge & Isolate SWR Caching:** Bounded LRU + stale-while-revalidate cache backed by Cloudflare `caches.default` and `ctx.waitUntil` on Workers (with automatic in-memory fallback in Node/Docker) protects free-tier weather APIs (NWS, Open-Meteo, IEM/SPC, ACIS, CARTO).

## Local Development & Verification

Requires **Node 24** (`.node-version`).

```bash
cp .env.example .env        # Optional: customize NWS_USER_AGENT or keys
npm ci
npm run dev
# Or run with Doppler-injected secrets (no plaintext .env / .dev.vars on disk):
npm run dev:doppler
```

Run canonical verification (see `AGENTS.md`):

```bash
npm run verify:fast   # lint, lint:solid, typecheck, check:standards, check:dead-code, check:deps, test
npm run verify        # verify:fast + cf:dry-run
```

## Deploying to Cloudflare Workers

```bash
npm run cf:build
npx --no-install wrangler deploy
```

## Running with Docker (Optional)

The app also builds into a slim `node:24-alpine` multi-stage Docker container running a single bundled ESM server (`dist/server/node.mjs`) with zero required API keys and no external database.

```bash
cp .env.example .env
docker compose up -d --build
```

### Environment Variables (All Optional, Runtime-Only)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Host port mapped on `127.0.0.1` to container port `3000`. |
| `TZ` | `America/Chicago` | Container timezone for logs and server timestamps. |
| `NWS_USER_AGENT` | `(mpls-weather-dashboard, personal-use@localhost)` | Identifying `User-Agent` sent to `api.weather.gov` (recommended to include your contact email per NWS policy). |
| `CARTO_API_KEY` | *(empty)* | Optional CARTO basemap key for `/api/tiles/basemap`. Leave blank to use public CARTO tiles. |
| `GEMINI_API_KEY` | *(empty)* | Optional Google Gemini API key enabling the AI Meteorologist Briefing & Q&A panel (`/api/weather/interpret`). When unset, the AI panel cleanly reports unavailability while the rest of the dashboard works normally. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Optional Gemini model override. |
| `TRUST_PROXY` | `false` | Set to `true` only when running behind a trusted reverse proxy (e.g., Caddy) so `/api/weather/interpret` rate limiting reads `X-Real-IP` / rightmost `X-Forwarded-For`. |

> **Outbound network note:** Requires outbound HTTPS (`443`) to `api.weather.gov`, `opengeo.ncep.noaa.gov`, `mapservices.weather.noaa.gov`, `www.spc.noaa.gov`, `*.open-meteo.com`, `data.rcc-acis.org`, `*.basemaps.cartocdn.com`, and optionally `mesonet.agron.iastate.edu` (fallback) and `generativelanguage.googleapis.com`.

- **Healthcheck Endpoint:** `GET /api/health` returns HTTP `200` with `Cache-Control: no-store` and zero external upstream API calls.
- **Common Docker Commands:** `npm run docker:build`, `npm run docker:up`, `npm run docker:down`.

## Stack

- **SolidJS 2.0** (`solid-js`, `@solidjs/web`) + **Vite 8** + **Tailwind CSS v4** + **[`@apadgett/design`](https://github.com/padgett-andrew/padgett-design)** (`data-accent="cerulean"`, shared Warm Midnight Sanctuary / Alabaster Linen tokens, self-hosted fonts, `public/theme-init.js`, and SolidJS UI primitives)
- **Hono** API router (`src/server/app.ts`) running natively on **Cloudflare Workers** (`@cloudflare/vite-plugin` + `wrangler`) and **Docker / Node 24** (`@hono/node-server` bundled from `src/server/node.ts`, `node:24-alpine` multi-stage build, non-root read-only runtime)
- **Custom SolidJS SVG Charts** (`src/components/charts/SvgCharts.tsx`) + **Leaflet** (lazily loaded via Solid `lazy()`) + zero-dependency Lucide SVG icons (`src/components/ui/Icons.tsx`)
- **Vitest 5** (fixture-based offline unit tests, zero live API dependencies)