"use client";

import { useState } from "react";
import {
  Loader2,
  MapPin,
  Navigation,
  Search,
  Star,
  X,
} from "lucide-react";
import type { LocationConfig } from "@/lib/config/locations";
import type { GeocodedLocation } from "@/providers/open-meteo/geocoding";

interface LocationBarProps {
  readonly activeLocation: LocationConfig;
  readonly favorites: readonly LocationConfig[];
  readonly onSelectLocation: (location: LocationConfig) => void;
  readonly onToggleFavorite: (location: LocationConfig) => void;
}

export function LocationBar({
  activeLocation,
  favorites,
  onSelectLocation,
  onToggleFavorite,
}: LocationBarProps) {
  const [searchOpen, setSearchOpen] = useState(false);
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
        setSearchOpen(false);
        setQuery("");
        setResults([]);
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
        "Browser GPS requires HTTPS or localhost. Use 'Change Location' to search manually, or access this server over HTTPS."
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
            ? "Location permission denied. Search manually instead."
            : "Could not determine your current location."
        );
      },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {/* Favorite toggle for active location */}
        <button
          type="button"
          onClick={() => onToggleFavorite(activeLocation)}
          title={isFavorite ? "Remove from favorites" : "Save to favorites"}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
            isFavorite
              ? "border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/20"
              : "border-slate-700 bg-slate-800/70 text-slate-300 hover:bg-slate-700"
          }`}
        >
          <Star
            className={`h-3.5 w-3.5 ${isFavorite ? "fill-amber-300 text-amber-300" : ""}`}
          />
          {isFavorite ? "Favorited" : "Favorite"}
        </button>

        {/* Change location trigger */}
        <button
          type="button"
          onClick={() => {
            setSearchOpen((v) => !v);
            setError(null);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700"
        >
          <MapPin className="h-3.5 w-3.5 text-sky-400" />
          Change Location
        </button>

        {/* Quick GPS button */}
        <button
          type="button"
          onClick={handleGeolocate}
          disabled={resolving}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-700 disabled:opacity-50"
        >
          {resolving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Navigation className="h-3.5 w-3.5 text-emerald-400" />
          )}
          Use My Location
        </button>

        {/* Saved Favorites Chips */}
        {favorites.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pl-1">
            {favorites.map((fav) => {
              const isActive = fav.id === activeLocation.id;
              return (
                <button
                  key={fav.id}
                  type="button"
                  onClick={() => onSelectLocation(fav)}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                    isActive
                      ? "border-sky-500/50 bg-sky-500/20 text-sky-200"
                      : "border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                  }`}
                >
                  {fav.name}, {fav.state}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Expandable manual city search */}
      {searchOpen && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-3">
          <form onSubmit={(e) => void handleSearch(e)} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search US city (e.g., Duluth, Chicago, Denver)..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950/80 py-2 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searching || resolving || query.trim().length < 2}
              className="rounded-lg border border-sky-500/40 bg-sky-500/20 px-3 py-2 text-xs font-medium text-sky-200 hover:bg-sky-500/30 disabled:opacity-50"
            >
              {searching ? "Searching..." : "Search"}
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              aria-label="Close location search"
              className="rounded-lg border border-slate-800 bg-slate-950/60 px-2 py-2 text-slate-400 hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </form>

          {results.length > 0 && (
            <ul className="mt-2 divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-slate-950/60">
              {results.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    disabled={resolving}
                    onClick={() =>
                      void resolveAndSelect(r.lat, r.lon, r.name, r.state)
                    }
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs text-slate-200 transition-colors hover:bg-slate-800/70 disabled:opacity-50"
                  >
                    <span>
                      <strong>{r.name}</strong>, {r.state}
                      {r.county ? (
                        <span className="text-slate-500"> · {r.county}</span>
                      ) : null}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {r.lat.toFixed(2)}, {r.lon.toFixed(2)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && (
        <p className="text-xs text-rose-300">{error}</p>
      )}
    </div>
  );
}
