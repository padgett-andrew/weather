# Weather (`weather.apadgett.com`)

An atmospheric, probability-honest meteorological web app — defaulting to **Minneapolis, MN** (NWS `MPX`, NEXRAD `KMPX`, stations `KMSP`, `KMIC`, `KSTP`, `KFCM`) with global city search, live saved-city conditions, and a 1-click Active US Weather showcase — that pairs a calm, glanceable daily experience with multi-model guidance, 96-hour ensemble spread, live sandwiched NEXRAD radar, thermal profiles, local NWS forecaster discussions, and server-grounded AI briefings.

Deployed natively on **Cloudflare Workers** at [`weather.apadgett.com`](https://weather.apadgett.com).

## Features

- **Atmospheric Hero & Adaptive Calm/Storm Views:** Weather- and solar-phase-reactive sky horizon wash (`clear-day`, `golden-hour`, `clear-night`, `overcast`, `rain`, `snow`, `storm`), bespoke multi-tone atmospheric SVG glyphs, 12-hour scannable hourly strip, live Air Quality (US AQI / PM2.5), seasonal temperature departure, clickable live radar preview card, and instant `°F / °C` unit switching.
- **PoP Deconstruction:** Separates ensemble member agreement (`%` of GEFS + ECMWF + ICON members with measurable precip) from conditional wet-member intensity (`P50` / `P90`), convective vs. stratiform signal (`CAPE`, `showers` vs. `rain`), and rolling 6-hour MSLP pressure trend.
- **96h Ensemble Spread (Low / Median / High):** Composable `@apadgett/design` monotone-spline SVG fan charts toggling between cumulative snowfall (with 1"+/4"+/8"+/12"+ exceedance odds) and liquid-equivalent QPF.
- **Batched Multi-Model Comparison:** Side-by-side table and full-resolution hourly overlay chart for NOAA NBM, NOAA HRRR, GFS, ECMWF IFS, and ICON, batched into 2 CONUS calls (1 global call) for minimal upstream fan-out.
- **Winter Storm Thermal Profile:** Implied snow-to-liquid ratio (SLR), aloft (`~5,000 ft` / `850 hPa`) vs. surface temperature profile with freezing threshold reference line, minimum freezing level, rain/snow/freezing-rain risk, and 12-hour black-ice refreeze alerts.
- **Sandwiched NEXRAD Radar & Spatial Storm Map:** Expanded `58–66vh` Leaflet map sandwiching live NOAA MRMS radar loops, SPC Day 1 convective outlook polygons, active NWS alert polygons, and gated WPC probabilistic Snow Bands / Storm Shape layers between CARTO base geography (`*_nolabels`) and crisp road/city labels (`*_only_labels`), paired with a floating glassmorphic playback bar (`1× / 2×`).
- **Global Search, `⌘K` Command Sheet & Active US Weather:** Press `⌘K` (or `/`) anywhere to search US or international cities (automatic Open-Meteo global fallback outside NWS coverage), inspect live saved-city temperatures, or jump in 1 click to the most active US weather spots.
- **NWS Area Forecast Discussion & Server-Grounded AI Briefing:** Parsed AFD reader (`.KEY MESSAGES`, `.SHORT TERM`, `.LONG TERM`, `.AVIATION`, raw text) paired with auto-loaded, 15-minute edge-cached Gemini briefings and bounded interactive Q&A (`/api/weather/briefing`, `/api/weather/interpret`).
- **Cloudflare-Native Caching & Rate Limiting:** Two-tier LRU + `caches.default` SWR caching with `ctx.waitUntil`, normalized cross-route observation/location cache keys, Cloudflare Workers `ratelimits` bindings (`AI_RATE_LIMITER`, `TELEMETRY_RATE_LIMITER`), and same-origin anti-hotlink protection on `/api/tiles/basemap/*`.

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

### Runtime Bindings & Secrets (All Optional)

| Binding / Secret | Default | Purpose |
|---|---|---|
| `NWS_USER_AGENT` | `(weather.apadgett.com, weather@apadgett.com)` | Identifying `User-Agent` sent to `api.weather.gov`. |
| `CARTO_API_KEY` | *(empty)* | Optional CARTO basemap key for `/api/tiles/basemap`. Leave blank to use public CARTO tiles. |
| `GEMINI_API_KEY` | *(empty)* | Optional Google Gemini API key enabling AI Meteorologist Briefings & Q&A. When unset, the AI panel degrades cleanly while the rest of the app works normally. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Optional Gemini model override. |
| `AI_RATE_LIMITER` | `wrangler.jsonc` (`15/60s`) | Cloudflare Workers Rate Limit binding protecting uncached AI calls. |
| `TELEMETRY_RATE_LIMITER` | `wrangler.jsonc` (`60/60s`) | Cloudflare Workers Rate Limit binding protecting `/api/telemetry`. |

> **Outbound network note:** Connects over HTTPS (`443`) to `api.weather.gov`, `opengeo.ncep.noaa.gov`, `mapservices.weather.noaa.gov`, `www.spc.noaa.gov`, `*.open-meteo.com`, `data.rcc-acis.org`, `*.basemaps.cartocdn.com`, and optionally `mesonet.agron.iastate.edu` and `generativelanguage.googleapis.com`.

- **Healthcheck Endpoint:** `GET /api/health` returns HTTP `200` with `Cache-Control: no-store` and zero external upstream API calls.

## Stack

- **SolidJS 2.0** (`solid-js`, `@solidjs/web`) + **Vite 8** + **Tailwind CSS v4** + **[`@apadgett/design`](https://github.com/padgett-andrew/padgett-design)** (`v2.0.0`, `data-accent="cerulean"`, Warm Obsidian / Alabaster Linen tokens, self-hosted fonts, `themeInitPlugin`, SolidJS UI primitives, and monotone-spline composable chart kit)
- **Hono** API router (`src/server/app.ts`) running natively on **Cloudflare Workers** (`@cloudflare/vite-plugin` + `wrangler`)
- **Leaflet** (lazily loaded via Solid `lazy()`) + zero-dependency bespoke atmospheric & Lucide SVG glyphs
- **Vitest 5** (fixture-based offline unit & jsdom DOM tests, zero live API dependencies)