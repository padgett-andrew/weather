import { createEffect, createSignal, For, Show } from "solid-js";
import { Loader2, MapPin, Navigation, Search, Star } from "@/components/ui/Icons";
import { Sheet } from "@/components/ui/Sheet";
import type { LocationConfig } from "@/lib/config/locations";
import { fetchLocationSearch, fetchResolvedLocation } from "@/lib/location-lookup";
import type { GeocodedLocation } from "@/lib/types/weather";

interface LocationSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly activeLocation: LocationConfig;
  readonly favorites: readonly LocationConfig[];
  readonly onSelectLocation: (location: LocationConfig) => void;
  readonly onToggleFavorite: (location: LocationConfig) => void;
}

const AUTOCOMPLETE_DEBOUNCE_MS = 250;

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
                class="flex min-h-[44px] w-full cursor-pointer items-center justify-between px-4 py-2.5 text-left text-xs transition hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50"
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
  readonly onToggleFavorite: (location: LocationConfig) => void;
  readonly onClose: () => void;
}) {
  return (
    <Show when={props.favorites.length > 0}>
      <div class="space-y-2">
        <div class="text-xs font-medium text-muted">Saved locations</div>
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <For each={props.favorites}>
            {(fav) => {
              const active = () => fav.id === props.activeLocation.id;
              return (
                <div
                  class={[
                    "flex min-h-[48px] items-center justify-between gap-1 rounded-2xl pl-3.5 pr-1.5 transition",
                    active()
                      ? "bg-accent-soft text-accent-bright"
                      : "bg-surface-calm text-text hover:bg-surface-elevated",
                  ]}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (!active()) props.onSelectLocation(fav);
                      props.onClose();
                    }}
                    class="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-center py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    <span class="truncate text-sm font-medium">
                      {fav.name}, {fav.state}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => props.onToggleFavorite(fav)}
                    aria-label={`Remove ${fav.name}, ${fav.state} from saved locations`}
                    title="Remove saved location"
                    class="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-amber-bright transition hover:bg-surface/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:h-9 sm:w-9"
                  >
                    <Star class="h-3.5 w-3.5 fill-current" />
                  </button>
                </div>
              );
            }}
          </For>
        </div>
      </div>
    </Show>
  );
}

function formatGeolocationError(geoErr: GeolocationPositionError): string {
  return geoErr.code === geoErr.PERMISSION_DENIED
    ? "Location permission denied. Search for a city above."
    : "Couldn’t find your location.";
}

function getGeolocationSupportError(): string | null {
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return "Location access requires HTTPS. Search for a city above.";
  }
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return "Location isn’t supported in this browser.";
  }
  return null;
}

function createAbortableGate() {
  let seq = 0;
  let controller: AbortController | null = null;
  return {
    next() {
      seq += 1;
      controller?.abort();
      controller = new AbortController();
      return { seq, controller };
    },
    isCurrent: (id: number) => id === seq,
    clearController: () => {
      controller = null;
    },
    cancel() {
      seq += 1;
      controller?.abort();
      controller = null;
    },
  };
}

function useLocationLookup(open: () => boolean) {
  const [query, setQuery] = createSignal("");
  const [results, setResults] = createSignal<GeocodedLocation[]>([]);
  const [searching, setSearching] = createSignal(false);
  const [resolving, setResolving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const searchGate = createAbortableGate();
  const resolveGate = createAbortableGate();
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  const clearDebounce = () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  const cancelPending = () => {
    clearDebounce();
    searchGate.cancel();
    resolveGate.cancel();
    setSearching(false);
    setResolving(false);
  };

  async function executeSearch(trimmed: string) {
    const { seq, controller } = searchGate.next();
    setSearching(true);
    setError(null);
    const out = await fetchLocationSearch(trimmed, controller.signal);
    if (!searchGate.isCurrent(seq) || out.aborted) return;
    searchGate.clearController();
    setResults(out.results);
    setError(out.error);
    setSearching(false);
  }

  createEffect(open, (isOpen) => {
    if (!isOpen) {
      cancelPending();
      setQuery("");
      setResults([]);
      setError(null);
    }
    return () => cancelPending();
  });

  createEffect(
    () => ({ isOpen: open(), text: query() }),
    ({ isOpen, text }) => {
      clearDebounce();
      if (!isOpen) return;
      const trimmed = text.trim();
      if (trimmed.length < 2) {
        searchGate.cancel();
        setSearching(false);
        setResults([]);
        setError(null);
        return;
      }
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        void executeSearch(trimmed);
      }, AUTOCOMPLETE_DEBOUNCE_MS);
      return () => clearDebounce();
    }
  );

  async function runSearch(e: SubmitEvent) {
    e.preventDefault();
    clearDebounce();
    const trimmed = query().trim();
    if (trimmed.length >= 2) await executeSearch(trimmed);
  }

  async function resolveAndSelect(
    lat: number,
    lon: number,
    onSelect: (location: LocationConfig) => void,
    onClose: () => void,
    name?: string,
    state?: string
  ) {
    const { seq, controller } = resolveGate.next();
    setResolving(true);
    setError(null);
    const out = await fetchResolvedLocation(lat, lon, controller.signal, name, state);
    if (!resolveGate.isCurrent(seq) || out.aborted) return;
    resolveGate.clearController();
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
    const supportErr = getGeolocationSupportError();
    if (supportErr) {
      setError(supportErr);
      return;
    }
    const { seq } = resolveGate.next();
    setResolving(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (resolveGate.isCurrent(seq)) {
          void resolveAndSelect(pos.coords.latitude, pos.coords.longitude, onSelect, onClose);
        }
      },
      (geoErr) => {
        if (!resolveGate.isCurrent(seq)) return;
        setResolving(false);
        setError(formatGeolocationError(geoErr));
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
              "inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[34px] sm:py-1.5",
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
                placeholder="Search US cities (e.g. Portland, ME)…"
                class="min-h-[44px] w-full rounded-full bg-surface-calm py-2.5 pl-10 pr-4 text-base text-text placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/40 sm:text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={lookup.searching() || lookup.query().trim().length < 2}
              class="min-h-[44px] shrink-0 cursor-pointer rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition hover:bg-accent-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50"
            >
              {lookup.searching() ? "…" : "Search"}
            </button>
          </form>

          <button
            type="button"
            onClick={() => lookup.geolocate(props.onSelectLocation, props.onClose)}
            disabled={lookup.resolving()}
            class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-surface-calm px-3.5 py-2 text-xs font-medium text-text-secondary transition hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50 sm:min-h-[36px] sm:py-1.5"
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
          onToggleFavorite={props.onToggleFavorite}
          onClose={props.onClose}
        />
      </div>
    </Sheet>
  );
}
