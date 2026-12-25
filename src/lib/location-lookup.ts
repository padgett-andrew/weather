import type { LocationConfig } from "@/lib/config/locations";
import type { GeocodedLocation, LocationPreviewItem } from "@/lib/types/weather";

export interface ShowcaseCityPayload {
  readonly location: LocationConfig;
  readonly preview: LocationPreviewItem;
}

export async function fetchLocationSearch(
  query: string,
  signal: AbortSignal
): Promise<{ results: GeocodedLocation[]; error: string | null; aborted?: boolean }> {
  try {
    const res = await fetch(`/api/location/search?q=${encodeURIComponent(query)}`, { signal });
    const data = (await res.json()) as {
      results?: GeocodedLocation[];
      error?: string;
    };
    if (!res.ok) return { results: [], error: data.error ?? "Search failed." };
    const results = data.results ?? [];
    return {
      results,
      error: results.length === 0 ? "No matching cities found." : null,
    };
  } catch {
    if (signal.aborted) return { results: [], error: null, aborted: true };
    return { results: [], error: "Couldn’t search right now." };
  }
}

export async function fetchResolvedLocation(
  lat: number,
  lon: number,
  signal: AbortSignal,
  name?: string,
  state?: string,
  timezone?: string
): Promise<{ location: LocationConfig | null; error: string | null; aborted?: boolean }> {
  try {
    const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
    if (name) params.set("name", name);
    if (state) params.set("state", state);
    if (timezone) params.set("tz", timezone);

    const res = await fetch(`/api/location/resolve?${params.toString()}`, { signal });
    const data = (await res.json()) as {
      location?: LocationConfig;
      error?: string;
    };
    if (!res.ok || !data.location) {
      return { location: null, error: data.error ?? "Couldn’t load that location." };
    }
    return { location: data.location, error: null };
  } catch {
    if (signal.aborted) return { location: null, error: null, aborted: true };
    return { location: null, error: "Couldn’t load that location." };
  }
}

export async function fetchActiveShowcase(
  signal: AbortSignal
): Promise<readonly ShowcaseCityPayload[]> {
  try {
    const res = await fetch("/api/location/showcase", { signal });
    if (!res.ok) return [];
    const data = (await res.json()) as { cities?: ShowcaseCityPayload[] };
    return data.cities ?? [];
  } catch {
    return [];
  }
}

export async function fetchLocationPreviews(
  locations: readonly Pick<LocationConfig, "id" | "lat" | "lon">[],
  signal: AbortSignal
): Promise<ReadonlyMap<string, LocationPreviewItem>> {
  if (locations.length === 0) return new Map();
  try {
    const coords = locations
      .slice(0, 12)
      .map((l) => `${l.id}:${l.lat.toFixed(4)},${l.lon.toFixed(4)}`)
      .join("|");
    const res = await fetch(`/api/location/previews?coords=${encodeURIComponent(coords)}`, {
      signal,
    });
    if (!res.ok) return new Map();
    const data = (await res.json()) as { previews?: LocationPreviewItem[] };
    return new Map((data.previews ?? []).map((p) => [p.id, p]));
  } catch {
    return new Map();
  }
}
