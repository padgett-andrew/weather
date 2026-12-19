import { createEffect, createSignal, For, Show } from "solid-js";
import { Loader2, MapPin, Navigation, Search, Star } from "@/components/ui/Icons";
import { Sheet } from "@/components/ui/Sheet";
import type { LocationConfig } from "@/lib/config/locations";
import type { GeocodedLocation } from "@/lib/types/weather";

interface LocationSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly activeLocation: LocationConfig;
  readonly favorites: readonly LocationConfig[];
  readonly onSelectLocation: (location: LocationConfig) => void;
  readonly onToggleFavorite: (location: LocationConfig) => void;
}

function SearchResultsList(props: {
  readonly results: readonly GeocodedLocation[];
  readonly resolving: boolean;
  readonly onPick: (loc: GeocodedLocation) => void;
}) {
  return (
    <Show when={props.results.length > 0}>
      <ul class="divide-y divide-border/50 overflow-hidden rounded-2xl bg-surface-calm">
        <For each={props.results}>
          {(r) => (
            <li>
              <button
                type="button"
                disabled={props.resolving}
                onClick={() => props.onPick(r)}
                class="flex min-h-[44px] w-full cursor-pointer items-center justify-between px-4 py-2.5 text-left text-xs transition hover:bg-surface-elevated disabled:opacity-50"
              >
                <span class="font-medium text-text">
                  {r.name}, {r.state}
                  <Show when={r.county}>
                    <span class="font-normal text-muted"> · {r.county}</span>
                  </Show>
                </span>
              </button>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

function SavedLocationsGrid(props: {
  readonly favorites: readonly LocationConfig[];
  readonly activeLocation: LocationConfig;
  readonly onSelectLocation: (location: LocationConfig) => void;
  readonly onClose: () => void;
}) {
  const hasOtherFavorites = () => props.favorites.some((f) => f.id !== props.activeLocation.id);

  return (
    <Show when={hasOtherFavorites()}>
      <div class="space-y-2">
        <div class="text-xs font-medium text-muted">Saved locations</div>
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <For each={props.favorites}>
            {(fav) => {
              const active = () => fav.id === props.activeLocation.id;
              return (
                <button
                  type="button"
                  onClick={() => {
                    if (!active()) props.onSelectLocation(fav);
                    props.onClose();
                  }}
                  class={[
                    "flex min-h-[48px] cursor-pointer items-center justify-between rounded-2xl px-3.5 py-2.5 text-left transition",
                    active()
                      ? "bg-accent-soft text-accent-bright"
                      : "bg-surface-calm text-text hover:bg-surface-elevated",
                  ]}
                >
                  <span class="text-sm font-medium">
                    {fav.name}, {fav.state}
                  </span>
                </button>
              );
            }}
          </For>
        </div>
      </div>
    </Show>
  );
}

async function fetchLocationSearch(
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

async function fetchResolvedLocation(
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

function useLocationLookup(open: () => boolean) {
  const [query, setQuery] = createSignal("");
  const [results, setResults] = createSignal<GeocodedLocation[]>([]);
  const [searching, setSearching] = createSignal(false);
  const [resolving, setResolving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  let searchSeq = 0;
  let resolveSeq = 0;
  let searchController: AbortController | null = null;
  let resolveController: AbortController | null = null;

  const cancelPending = () => {
    searchSeq += 1;
    resolveSeq += 1;
    searchController?.abort();
    searchController = null;
    resolveController?.abort();
    resolveController = null;
    setSearching(false);
    setResolving(false);
  };

  createEffect(open, (isOpen) => {
    if (!isOpen) cancelPending();
    return () => cancelPending();
  });

  async function runSearch(e: SubmitEvent) {
    e.preventDefault();
    const trimmed = query().trim();
    if (trimmed.length < 2) return;
    const seq = ++searchSeq;
    searchController?.abort();
    const controller = new AbortController();
    searchController = controller;

    setSearching(true);
    setError(null);
    const out = await fetchLocationSearch(trimmed, controller.signal);
    if (seq !== searchSeq || out.aborted) return;
    searchController = null;
    setResults(out.results);
    setError(out.error);
    setSearching(false);
  }

  async function resolveAndSelect(
    lat: number,
    lon: number,
    onSelect: (location: LocationConfig) => void,
    onClose: () => void,
    name?: string,
    state?: string
  ) {
    const seq = ++resolveSeq;
    resolveController?.abort();
    const controller = new AbortController();
    resolveController = controller;

    setResolving(true);
    setError(null);
    const out = await fetchResolvedLocation(lat, lon, controller.signal, name, state);
    if (seq !== resolveSeq || out.aborted) return;
    resolveController = null;
    if (out.location) {
      onSelect(out.location);
      setQuery("");
      setResults([]);
      onClose();
    } else {
      setError(out.error);
    }
    setResolving(false);
  }

  function geolocate(onSelect: (location: LocationConfig) => void, onClose: () => void) {
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setError("Location access requires HTTPS. Search for a city above.");
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("Location isn’t supported in this browser.");
      return;
    }
    const seq = ++resolveSeq;
    resolveController?.abort();
    resolveController = null;
    setResolving(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (seq !== resolveSeq) return;
        void resolveAndSelect(pos.coords.latitude, pos.coords.longitude, onSelect, onClose);
      },
      (geoErr) => {
        if (seq !== resolveSeq) return;
        setResolving(false);
        setError(
          geoErr.code === geoErr.PERMISSION_DENIED
            ? "Location permission denied. Search for a city above."
            : "Couldn’t find your location."
        );
      },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  }

  return {
    query,
    setQuery,
    results,
    searching,
    resolving,
    error,
    runSearch,
    resolveAndSelect,
    geolocate,
  };
}

export function LocationSheet(props: LocationSheetProps) {
  const lookup = useLocationLookup(() => props.open);
  const isFavorite = () => props.favorites.some((f) => f.id === props.activeLocation.id);

  return (
    <Sheet open={props.open} onClose={props.onClose} title="Locations">
      <div class="space-y-5">
        <div class="tonal-tile flex flex-wrap items-center justify-between gap-3 p-4">
          <div class="flex items-center gap-2">
            <MapPin class="h-4 w-4 text-accent-bright" />
            <span class="font-display text-base font-semibold text-text">
              {props.activeLocation.name}, {props.activeLocation.state}
            </span>
          </div>

          <button
            type="button"
            onClick={() => props.onToggleFavorite(props.activeLocation)}
            class={[
              "inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition sm:min-h-[34px] sm:py-1.5",
              isFavorite()
                ? "bg-amber-soft text-amber-bright"
                : "bg-surface-elevated text-text-secondary hover:text-text",
            ]}
          >
            <Star class={["h-3.5 w-3.5", isFavorite() ? "fill-current" : ""]} />
            {isFavorite() ? "Saved" : "Save"}
          </button>
        </div>

        <div class="space-y-2.5">
          <form onSubmit={(e) => void lookup.runSearch(e)} class="flex gap-2">
            <div class="relative min-w-0 flex-1">
              <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={lookup.query()}
                onInput={(e) => lookup.setQuery(e.currentTarget.value)}
                aria-label="Search US cities"
                placeholder="Search US cities…"
                class="min-h-[44px] w-full rounded-full bg-surface-calm py-2.5 pl-10 pr-4 text-base text-text placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/40 sm:text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={lookup.searching() || lookup.query().trim().length < 2}
              class="min-h-[44px] shrink-0 cursor-pointer rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition hover:bg-accent-bright disabled:opacity-50"
            >
              {lookup.searching() ? "…" : "Search"}
            </button>
          </form>

          <button
            type="button"
            onClick={() => lookup.geolocate(props.onSelectLocation, props.onClose)}
            disabled={lookup.resolving()}
            class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-surface-calm px-3.5 py-2 text-xs font-medium text-text-secondary transition hover:bg-surface-elevated hover:text-text disabled:opacity-50 sm:min-h-[36px] sm:py-1.5"
          >
            <Show
              when={lookup.resolving()}
              fallback={<Navigation class="h-3.5 w-3.5 text-sage-bright" />}
            >
              <Loader2 class="h-3.5 w-3.5 animate-spin motion-reduce:animate-none text-accent-bright" />
            </Show>
            Use current location
          </button>

          <Show when={lookup.error()}>
            {(err) => (
              <p class="rounded-xl bg-rose-soft px-3.5 py-2.5 text-xs text-rose-bright">{err()}</p>
            )}
          </Show>

          <SearchResultsList
            results={lookup.results()}
            resolving={lookup.resolving()}
            onPick={(r) =>
              void lookup.resolveAndSelect(
                r.lat,
                r.lon,
                props.onSelectLocation,
                props.onClose,
                r.name,
                r.state
              )
            }
          />
        </div>

        <SavedLocationsGrid
          favorites={props.favorites}
          activeLocation={props.activeLocation}
          onSelectLocation={props.onSelectLocation}
          onClose={props.onClose}
        />
      </div>
    </Sheet>
  );
}
