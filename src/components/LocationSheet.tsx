"use client";

import { useState } from "react";
import { Loader2, MapPin, Navigation, Search, Star } from "lucide-react";
import type { LocationConfig } from "@/lib/config/locations";
import type { GeocodedLocation } from "@/providers/open-meteo/geocoding";
import { Badge } from "@/components/ui/Primitives";
import { Sheet } from "@/components/ui/Sheet";

interface LocationSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly activeLocation: LocationConfig;
  readonly favorites: readonly LocationConfig[];
  readonly onSelectLocation: (location: LocationConfig) => void;
  readonly onToggleFavorite: (location: LocationConfig) => void;
}

export function LocationSheet({
  open,
  onClose,
  activeLocation,
  favorites,
  onSelectLocation,
  onToggleFavorite,
}: LocationSheetProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodedLocation[]>([]);
  const [searching, setSearching] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isFavorite = favorites.some((f) => f.id === activeLocation.id);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) return;

    setSearching(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/location/search?q=${encodeURIComponent(trimmed)}`
      );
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

  async function resolveAndSelect(
    lat: number,
    lon: number,
    name?: string,
    state?: string
  ) {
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
        onSelectLocation(data.location);
        setQuery("");
        setResults([]);
        onClose();
      }
    } catch {
      setError("Network error while resolving NWS location.");
    } finally {
      setResolving(false);
    }
  }

  function handleGeolocate() {
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setError(
        "Browser GPS requires HTTPS or localhost. Search for a US city below instead."
      );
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
      open={open}
      onClose={onClose}
      title="Locations & NWS Stations"
      subtitle="Switch US cities, manage saved stations, or locate via GPS"
    >
      <div className="space-y-5">
        {/* Active Location Summary */}
        <div className="sanctuary-subcard flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-accent-bright" />
              <span className="font-display text-base font-semibold text-text">
                {activeLocation.name}, {activeLocation.state}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
              <Badge tone="accent" className="num">
                NWS {activeLocation.nwsOffice} · {activeLocation.nexradSite}
              </Badge>
              <span className="num">
                {activeLocation.lat.toFixed(2)}°N, {Math.abs(activeLocation.lon).toFixed(2)}°W
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onToggleFavorite(activeLocation)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
              isFavorite
                ? "border-amber/35 bg-amber-soft text-amber-bright"
                : "border-border-strong bg-surface-elevated text-text-secondary hover:text-text"
            }`}
          >
            <Star
              className={`h-3.5 w-3.5 ${isFavorite ? "fill-current" : ""}`}
            />
            {isFavorite ? "Saved" : "Save"}
          </button>
        </div>

        {/* Search US City */}
        <div className="space-y-2.5">
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-muted">
            Search any US city
          </label>
          <form onSubmit={(e) => void handleSearch(e)} className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Minneapolis, Duluth, Denver, Seattle…"
                className="w-full rounded-full border border-border-strong bg-surface-calm py-2.5 pl-10 pr-4 text-sm text-text placeholder:text-muted focus:border-accent focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searching || query.trim().length < 2}
              className="shrink-0 cursor-pointer rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition hover:bg-accent-bright disabled:opacity-50"
            >
              {searching ? "…" : "Search"}
            </button>
          </form>

          <button
            type="button"
            onClick={handleGeolocate}
            disabled={resolving}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-surface-elevated px-3.5 py-1.5 text-xs font-medium text-text-secondary transition hover:bg-surface-hover hover:text-text disabled:opacity-50"
          >
            {resolving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-bright" />
            ) : (
              <Navigation className="h-3.5 w-3.5 text-sage-bright" />
            )}
            Use Current GPS Location
          </button>

          {error && (
            <p className="rounded-xl border border-rose/30 bg-rose-soft px-3.5 py-2 text-xs text-rose-bright">
              {error}
            </p>
          )}

          {results.length > 0 && (
            <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface-calm">
              {results.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() =>
                      void resolveAndSelect(r.lat, r.lon, r.name, r.state)
                    }
                    className="flex w-full cursor-pointer items-center justify-between px-4 py-2.5 text-left text-xs transition hover:bg-surface-elevated disabled:opacity-50"
                  >
                    <span className="font-medium text-text">
                      {r.name}, {r.state}
                      {r.county ? (
                        <span className="font-normal text-muted">
                          {" "}
                          · {r.county}
                        </span>
                      ) : null}
                    </span>
                    <span className="num text-[11px] text-muted">
                      {r.lat.toFixed(2)}, {r.lon.toFixed(2)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Saved Locations */}
        {favorites.length > 0 && (
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Saved locations
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {favorites.map((fav) => {
                const active = fav.id === activeLocation.id;
                return (
                  <button
                    key={fav.id}
                    type="button"
                    onClick={() => {
                      onSelectLocation(fav);
                      onClose();
                    }}
                    className={`flex cursor-pointer items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left transition ${
                      active
                        ? "border-accent/40 bg-accent-soft text-accent-bright"
                        : "border-border bg-surface-calm text-text hover:bg-surface-elevated"
                    }`}
                  >
                    <div>
                      <div className="text-sm font-medium">
                        {fav.name}, {fav.state}
                      </div>
                      <div className="num text-[11px] text-muted">
                        NWS {fav.nwsOffice} · {fav.nexradSite}
                      </div>
                    </div>
                    {active && <Badge tone="accent">Active</Badge>}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
