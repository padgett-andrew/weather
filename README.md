# MSP Meteo — Minneapolis Meteorological Dashboard

A personal-use meteorological web app focused on **Minneapolis, MN** (NWS `MPX`, NEXRAD `KMPX`, stations `KMSP`, `KMIC`, `KSTP`, `KFCM`) that deconstructs consumer forecast simplifications into ensemble spread, thermal profiles, multi-model guidance, and local forecaster discussions.

## Features (MVP)

- **Twin Cities METAR Strip:** Live observations across `KMSP` (primary) and metro relievers (`KMIC`, `KSTP`, `KFCM`) with metro temperature spread (`ΔT`), peak gusts, and active NWS MPX alerts.
- **"Why This Forecast?" PoP Deconstruction:** Separates ensemble member agreement (`%` of GEFS + ECMWF + ICON members with measurable precip) from conditional wet-member intensity (`P50` / `P90`), convective vs. stratiform signal (`CAPE`, `showers` vs. `rain`), and 6-hour MSLP pressure trend.
- **NWS MPX Area Forecast Discussion Reader:** Parsed tabs for `.KEY MESSAGES`, `.SHORT TERM`, `.LONG TERM`, `.AVIATION`, and raw text with forecaster signature.
- **72h Ensemble Spread (P10 / P50 / P90):** Recharts fan chart toggling between cumulative snowfall and liquid-equivalent QPF alongside hourly member agreement.
- **Winter Storm Reality Check:** Implied snow-to-liquid ratio (SLR), 850 hPa temperature vs. surface temperature profile with `0°C` reference line, minimum freezing level, rain/snow/freezing-rain risk, and 12-hour black-ice refreeze alerts.
- **Interactive KMPX NEXRAD Radar & Convective Map:** 50-minute animated IEM NEXRAD base reflectivity loop, SPC Day 1 convective outlook polygons, active NWS alert polygons, and recent Local Storm Reports.
- **Multi-Model Comparison:** Side-by-side table and hourly overlay chart for NOAA NBM, NOAA HRRR, GFS, ECMWF IFS, and ICON.

## Stack

- **Next.js 15** (App Router, TypeScript) + **Tailwind CSS v4**
- **Cloudflare Workers** via `@opennextjs/cloudflare` + `wrangler`
- **Recharts** + **Leaflet** (dynamically loaded client-side)
- **Vitest** (fixture-based unit tests, no live API dependencies)

## Local Development & Verification

```bash
cp .env.example .dev.vars   # Optional: customize NWS_USER_AGENT
npm install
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

## Deploying to Cloudflare Workers

```bash
npm run cf:build
npx wrangler deploy
```