import type { LocationConfig } from "@/lib/config/locations";
import type { GeocodedLocation } from "@/lib/types/weather";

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
      error: results.length === 0 ? "No matching US cities." : null,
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
  state?: string
): Promise<{ location: LocationConfig | null; error: string | null; aborted?: boolean }> {
  try {
    const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
    if (name) params.set("name", name);
    if (state) params.set("state", state);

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
