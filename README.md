# MSP Meteo — Minneapolis Meteorological Dashboard

A self-hosted, personal-use meteorological web app focused on **Minneapolis, MN** (NWS `MPX`, NEXRAD `KMPX`, stations `KMSP`, `KMIC`, `KSTP`, `KFCM`) — with dynamic US city search — that deconstructs consumer forecast simplifications into ensemble spread, thermal profiles, multi-model guidance, and local forecaster discussions.

## Features (MVP)

- **Twin Cities METAR Strip:** Live observations across `KMSP` (primary) and metro relievers (`KMIC`, `KSTP`, `KFCM`) with metro temperature spread (`ΔT`), peak gusts, and active NWS MPX alerts.
- **"Why This Forecast?" PoP Deconstruction:** Separates ensemble member agreement (`%` of GEFS + ECMWF + ICON members with measurable precip) from conditional wet-member intensity (`P50` / `P90`), convective vs. stratiform signal (`CAPE`, `showers` vs. `rain`), and 6-hour MSLP pressure trend.
- **NWS MPX Area Forecast Discussion Reader:** Parsed tabs for `.KEY MESSAGES`, `.SHORT TERM`, `.LONG TERM`, `.AVIATION`, and raw text with forecaster signature.
- **72h Ensemble Spread (P10 / P50 / P90):** Interactive SVG fan chart toggling between cumulative snowfall and liquid-equivalent QPF alongside hourly member agreement.
- **Winter Storm Reality Check:** Implied snow-to-liquid ratio (SLR), 850 hPa temperature vs. surface temperature profile with `0°C` reference line, minimum freezing level, rain/snow/freezing-rain risk, and 12-hour black-ice refreeze alerts.
- **Interactive KMPX NEXRAD Radar & Convective Map:** 50-minute animated IEM NEXRAD base reflectivity loop, SPC Day 1 convective outlook polygons, active NWS alert polygons, and recent Local Storm Reports.
- **Multi-Model Comparison:** Side-by-side table and hourly overlay chart for NOAA NBM, NOAA HRRR, GFS, ECMWF IFS, and ICON.
- **Built-In Server-Side TTL/SWR Cache:** Bounded in-memory LRU + stale-while-revalidate cache inside the container protects free-tier weather APIs (NWS, Open-Meteo, IEM/SPC, ACIS, CARTO) without requiring Redis or an external CDN.

## Running on a Home Server with Docker

The entire dashboard runs in a **single Docker container** with **zero required API keys** and no external database.

### 1. Quick Start (Zero Config)

```bash
# Optional: create .env if you want to customize port, NWS contact, or optional API keys
cp .env.example .env

# Build and start in detached mode (works with or without a .env file)
docker compose up -d --build
```

Open the dashboard from your home server or any device on your LAN:

- Localhost: `http://localhost:3000`
- Home LAN: `http://<your-server-ip>:3000`

### 2. Environment Variables (All Optional, Runtime-Only)

All settings are read at container runtime — you do **not** need to rebuild the image to change keys or settings (just run `docker compose up -d`).

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Host port mapped to container port `3000`. |
| `TZ` | `America/Chicago` | Container timezone for logs and server timestamps. |
| `NWS_USER_AGENT` | `(mpls-weather-dashboard, personal-use@localhost)` | Identifying `User-Agent` sent to `api.weather.gov` (recommended to include your contact email per NWS policy). |
| `CARTO_API_KEY` | *(empty)* | Optional CARTO basemap key for `/api/tiles/basemap`. Leave blank to use public CARTO dark tiles; if you supply a domain-restricted key, ensure it permits your LAN origin or leave it unset. |
| `GEMINI_API_KEY` | *(empty)* | Optional Google Gemini API key enabling the AI Meteorologist Briefing & Q&A panel (`/api/weather/interpret`). When unset, the AI panel cleanly reports unavailability while the rest of the dashboard works normally. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Optional Gemini model override. |

> **Outbound network note:** The container requires outbound HTTPS (`443`) to fetch live public weather data (`api.weather.gov`, `*.open-meteo.com`, `mesonet.agron.iastate.edu`, `www.spc.noaa.gov`, `data.rcc-acis.org`, `*.basemaps.cartocdn.com`, and optionally `generativelanguage.googleapis.com`). The browser also loads live IEM NEXRAD radar tiles directly over HTTPS.

### 3. Home-Server LAN Notes (GPS, Reverse Proxy & Iframes)

- **Browser GPS over LAN HTTP:** Modern browsers restrict `navigator.geolocation` ("Use My Location") to `localhost` or `HTTPS`. When accessing your server over plain HTTP on a LAN IP (e.g., `http://192.168.1.50:3000`), use **Change Location** (manual US city search + favorites saved in browser `localStorage`) or place the container behind a local HTTPS reverse proxy (Caddy, Nginx, Traefik, or Tailscale Serve).
- **Embedding in Dashboards (Home Assistant / Homarr):** Baseline security headers in `src/server/app.ts` and `src/server/worker.ts` include `X-Frame-Options: DENY` to prevent clickjacking. If you intentionally want to embed the dashboard in a private LAN iframe, adjust that header and rebuild the image.
- **Healthcheck Endpoint:** `GET /api/health` returns HTTP `200` with `Cache-Control: no-store` and zero external upstream API calls. The Docker `HEALTHCHECK` probes it automatically every 30 seconds.

### 4. Common Operations

```bash
# View container status & health
docker compose ps

# Follow container logs
docker compose logs -f weather

# Pull updates and rebuild
git pull
docker compose up -d --build

# Stop and remove container
docker compose down
```

Convenience npm scripts are also provided: `npm run docker:build`, `npm run docker:up`, and `npm run docker:down`.

## Stack

- **SolidJS 2.0** (`solid-js`, `@solidjs/web`) + **Vite 8** + **Tailwind CSS v4** + **[`@apadgett/design`](https://github.com/padgett-andrew/padgett-design)** (`data-accent="cerulean"`, shared Warm Midnight Sanctuary / Alabaster Linen tokens, self-hosted fonts, `public/theme-init.js`, and SolidJS UI primitives)
- **Hono** API router (`src/server/app.ts`) running natively on **Cloudflare Workers** (`@cloudflare/vite-plugin` + `wrangler`) and **Docker / Node** (`@hono/node-server` in `src/server/node.ts`, `node:22-alpine` multi-stage build, non-root runtime)
- **Custom SolidJS SVG Charts** (`src/components/charts/SvgCharts.tsx`) + **Leaflet** (lazily loaded via Solid `lazy()`) + zero-dependency Lucide SVG icons (`src/components/ui/Icons.tsx`)
- **Vitest 5** (fixture-based unit tests, no live API dependencies)

## Local Development & Verification

```bash
cp .env.example .env        # Optional: customize NWS_USER_AGENT or keys
npm ci
npm run dev
```

Run all required checks (see `AGENTS.md`):

```bash
npm run typecheck
npm test
npm run check:sizes
npm run build
npm run cf:dry-run
```

## Deploying to Cloudflare Workers (Optional)

```bash
npm run cf:build
npx wrangler deploy
```