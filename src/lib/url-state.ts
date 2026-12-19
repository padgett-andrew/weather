import {
  coordinatesSchema,
  isNearMinneapolis,
  type LocationConfig,
  locationConfigSchema,
  MINNEAPOLIS_LOCATION,
} from "@/lib/config/locations";
import type { WeatherTab } from "@/lib/types/dashboard";

const VALID_TABS = new Set<WeatherTab>(["today", "radar", "models", "discussion"]);

export interface ParsedWeatherUrlState {
  readonly lat: number | null;
  readonly lon: number | null;
  readonly tab: WeatherTab | null;
}

export function parseWeatherUrlParams(search: string): ParsedWeatherUrlState {
  const params = new URLSearchParams(search);
  const rawTab = params.get("tab")?.trim().toLowerCase() ?? "";
  const tab = VALID_TABS.has(rawTab as WeatherTab) ? (rawTab as WeatherTab) : null;

  const rawLat = params.get("lat");
  const rawLon = params.get("lon");
  if (rawLat !== null && rawLon !== null) {
    const parsed = coordinatesSchema.safeParse({ lat: rawLat, lon: rawLon });
    if (parsed.success) {
      return { lat: parsed.data.lat, lon: parsed.data.lon, tab };
    }
  }
  return { lat: null, lon: null, tab };
}

export function buildWeatherUrl(
  pathname: string,
  loc: Pick<LocationConfig, "lat" | "lon">,
  tab: WeatherTab
): string {
  const params = new URLSearchParams();
  params.set("lat", loc.lat.toFixed(4));
  params.set("lon", loc.lon.toFixed(4));
  params.set("tab", tab);
  return `${pathname}?${params.toString()}`;
}

export function syncWeatherUrl(loc: Pick<LocationConfig, "lat" | "lon">, tab: WeatherTab): void {
  if (typeof window === "undefined" || typeof window.history?.replaceState !== "function") return;
  const next = buildWeatherUrl(window.location.pathname || "/", loc, tab);
  const current = `${window.location.pathname}${window.location.search}`;
  if (next !== current) {
    window.history.replaceState(null, "", next);
  }
}

function readStoredJson(key: string): unknown {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function readValidatedLocation(key: string, fallback: LocationConfig): LocationConfig {
  const parsed = locationConfigSchema.safeParse(readStoredJson(key));
  return parsed.success ? parsed.data : fallback;
}

export function readValidatedFavorites(key: string, fallback: LocationConfig[]): LocationConfig[] {
  const raw = readStoredJson(key);
  if (!Array.isArray(raw)) return fallback;
  const seen = new Set<string>();
  const valid: LocationConfig[] = [];
  for (const item of raw) {
    const parsed = locationConfigSchema.safeParse(item);
    if (parsed.success && !seen.has(parsed.data.id)) {
      seen.add(parsed.data.id);
      valid.push(parsed.data);
    }
  }
  return valid.length > 0 ? valid : fallback;
}

export function writeStoredJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage errors
  }
}

export function findMatchingLocation(
  lat: number,
  lon: number,
  candidates: readonly LocationConfig[]
): LocationConfig | null {
  if (isNearMinneapolis(lat, lon)) return MINNEAPOLIS_LOCATION;
  return (
    candidates.find((c) => Math.abs(c.lat - lat) < 0.025 && Math.abs(c.lon - lon) < 0.025) ?? null
  );
}
