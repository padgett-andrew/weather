import { createSignal, For, Show } from "solid-js";
import { Loader2, MapPin, Navigation, Search, Star } from "@/components/ui/Icons";
import { Badge } from "@/components/ui/Primitives";
import { Sheet } from "@/components/ui/Sheet";
import type { LocationConfig } from "@/lib/config/locations";
import type { GeocodedLocation } from "@/providers/open-meteo/geocoding";

interface LocationSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly activeLocation: LocationConfig;
  readonly favorites: readonly LocationConfig[];
  readonly onSelectLocation: (location: LocationConfig) => void;
  readonly onToggleFavorite: (location: LocationConfig) => void;
}

export function LocationSheet(props: LocationSheetProps) {
  const [query, setQuery] = createSignal("");
  const [results, setResults] = createSignal<GeocodedLocation[]>([]);
  const [searching, setSearching] = createSignal(false);
  const [resolving, setResolving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const isFavorite = () => props.favorites.some((f) => f.id === props.activeLocation.id);

  async function handleSearch(e: SubmitEvent) {
    e.preventDefault();
    const trimmed = query().trim();
    if (trimmed.length < 2) return;

    setSearching(true);
    setError(null);
    try {
      const res = await fetch(`/api/location/search?q=${encodeURIComponent(trimmed)}`);
      const data = (await res.json()) as {
        results?: GeocodedLocation[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Search failed");
        setResults([]);
      } else {
        setResults(data.results ?? []);
        if ((data.results ?? []).length === 0) {
          setError("No matching US cities found.");
        }
      }
    } catch {
      setError("Network error while searching locations.");
    } finally {
      setSearching(false);
    }
  }

  async function resolveAndSelect(lat: number, lon: number, name?: string, state?: string) {
    setResolving(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        lat: String(lat),
        lon: String(lon),
      });
      if (name) params.set("name", name);
      if (state) params.set("state", state);

      const res = await fetch(`/api/location/resolve?${params.toString()}`);
      const data = (await res.json()) as {
        location?: LocationConfig;
        error?: string;
      };
      if (!res.ok || !data.location) {
        setError(data.error ?? "Could not resolve NWS metadata for location.");
      } else {
        props.onSelectLocation(data.location);
        setQuery("");
        setResults([]);
        props.onClose();
      }
    } catch {
      setError("Network error while resolving NWS location.");
    } finally {
      setResolving(false);
    }
  }

  function handleGeolocate() {
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setError("Browser GPS requires HTTPS or localhost. Search for a US city below instead.");
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("Geolocation is not supported by this browser.");
      return;
    }
    setResolving(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void resolveAndSelect(pos.coords.latitude, pos.coords.longitude);
      },
      (geoErr) => {
        setResolving(false);
        setError(
          geoErr.code === geoErr.PERMISSION_DENIED
            ? "Location permission denied. Search manually below."
            : "Could not determine your current location."
        );
      },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  }

  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title="Locations & NWS Stations"
      subtitle="Switch US cities, manage saved stations, or locate via GPS"
    >
      <div class="space-y-5">
        <div class="sanctuary-subcard flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <div class="flex items-center gap-2">
              <MapPin class="h-4 w-4 text-accent-bright" />
              <span class="font-display text-base font-semibold text-text">
                {props.activeLocation.name}, {props.activeLocation.state}
              </span>
            </div>
            <div class="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
              <Badge tone="accent" class="num">
                NWS {props.activeLocation.nwsOffice} · {props.activeLocation.nexradSite}
              </Badge>
              <span class="num">
                {props.activeLocation.lat.toFixed(2)}°N,{" "}
                {Math.abs(props.activeLocation.lon).toFixed(2)}°W
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => props.onToggleFavorite(props.activeLocation)}
            class={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
              isFavorite()
                ? "border-amber/35 bg-amber-soft text-amber-bright"
                : "border-border-strong bg-surface-elevated text-text-secondary hover:text-text"
            }`}
          >
            <Star class={`h-3.5 w-3.5 ${isFavorite() ? "fill-current" : ""}`} />
            {isFavorite() ? "Saved" : "Save"}
          </button>
        </div>

        <div class="space-y-2.5">
          <label class="block text-[11px] font-semibold uppercase tracking-wider text-muted">
            Search any US city
          </label>
          <form onSubmit={(e) => void handleSearch(e)} class="flex gap-2">
            <div class="relative min-w-0 flex-1">
              <Search class="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={query()}
                onInput={(e) => setQuery(e.currentTarget.value)}
                placeholder="Minneapolis, Duluth, Denver, Seattle…"
                class="w-full rounded-full border border-border-strong bg-surface-calm py-2.5 pl-10 pr-4 text-sm text-text placeholder:text-muted focus:border-accent focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searching() || query().trim().length < 2}
              class="shrink-0 cursor-pointer rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition hover:bg-accent-bright disabled:opacity-50"
            >
              {searching() ? "…" : "Search"}
            </button>
          </form>

          <button
            type="button"
            onClick={handleGeolocate}
            disabled={resolving()}
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-surface-elevated px-3.5 py-1.5 text-xs font-medium text-text-secondary transition hover:bg-surface-hover hover:text-text disabled:opacity-50"
          >
            <Show
              when={resolving()}
              fallback={<Navigation class="h-3.5 w-3.5 text-sage-bright" />}
            >
              <Loader2 class="h-3.5 w-3.5 animate-spin text-accent-bright" />
            </Show>
            Use Current GPS Location
          </button>

          <Show when={error()}>
            {(err) => (
              <p class="rounded-xl border border-rose/30 bg-rose-soft px-3.5 py-2 text-xs text-rose-bright">
                {err()}
              </p>
            )}
          </Show>

          <Show when={results().length > 0}>
            <ul class="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface-calm">
              <For each={results()}>
                {(r) => (
                  <li>
                    <button
                      type="button"
                      disabled={resolving()}
                      onClick={() => void resolveAndSelect(r.lat, r.lon, r.name, r.state)}
                      class="flex w-full cursor-pointer items-center justify-between px-4 py-2.5 text-left text-xs transition hover:bg-surface-elevated disabled:opacity-50"
                    >
                      <span class="font-medium text-text">
                        {r.name}, {r.state}
                        <Show when={r.county}>
                          <span class="font-normal text-muted"> · {r.county}</span>
                        </Show>
                      </span>
                      <span class="num text-[11px] text-muted">
                        {r.lat.toFixed(2)}, {r.lon.toFixed(2)}
                      </span>
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>

        <Show when={props.favorites.length > 0}>
          <div class="space-y-2">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Saved locations
            </div>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <For each={props.favorites}>
                {(fav) => {
                  const active = () => fav.id === props.activeLocation.id;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        props.onSelectLocation(fav);
                        props.onClose();
                      }}
                      class={`flex cursor-pointer items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left transition ${
                        active()
                          ? "border-accent/40 bg-accent-soft text-accent-bright"
                          : "border-border bg-surface-calm text-text hover:bg-surface-elevated"
                      }`}
                    >
                      <div>
                        <div class="text-sm font-medium">
                          {fav.name}, {fav.state}
                        </div>
                        <div class="num text-[11px] text-muted">
                          NWS {fav.nwsOffice} · {fav.nexradSite}
                        </div>
                      </div>
                      <Show when={active()}>
                        <Badge tone="accent">Active</Badge>
                      </Show>
                    </button>
                  );
                }}
              </For>
            </div>
          </div>
        </Show>
      </div>
    </Sheet>
  );
}
