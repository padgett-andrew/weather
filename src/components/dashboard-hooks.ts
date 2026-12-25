import { createEffect, createSignal } from "solid-js";
import {
  type LocationConfig,
  locationConfigSchema,
  MINNEAPOLIS_LOCATION,
} from "@/lib/config/locations";
import { formatRelativeAge } from "@/lib/dashboard-cache";
import {
  findMatchingLocation,
  readValidatedFavorites,
  readValidatedLocation,
  writeStoredJson,
} from "@/lib/url-state";

const FAVORITES_KEY = "msp-meteo:favorites:v1";
const ACTIVE_LOC_KEY = "msp-meteo:active-location:v1";
const STALE_CACHE_NOTICE_MS = 30 * 60_000;

export function useSavedLocations(
  urlCoords: { readonly lat: number; readonly lon: number } | null
) {
  const initialFavs = readValidatedFavorites(FAVORITES_KEY, [MINNEAPOLIS_LOCATION]);
  const storedLoc = readValidatedLocation(ACTIVE_LOC_KEY, MINNEAPOLIS_LOCATION);
  const urlMatch = urlCoords
    ? findMatchingLocation(urlCoords.lat, urlCoords.lon, [storedLoc, ...initialFavs])
    : null;
  const [activeLocation, setActiveLocation] = createSignal<LocationConfig>(urlMatch ?? storedLoc);
  const [favorites, setFavorites] = createSignal<LocationConfig[]>(initialFavs);
  const [resolvingUrlCoords, setResolvingUrlCoords] = createSignal(Boolean(urlCoords && !urlMatch));

  const selectLocation = (loc: LocationConfig) => {
    setActiveLocation(loc);
    writeStoredJson(ACTIVE_LOC_KEY, loc);
  };

  const toggleFavorite = (loc: LocationConfig) => {
    setFavorites((prev) => {
      const next = prev.some((f) => f.id === loc.id)
        ? prev.filter((f) => f.id !== loc.id)
        : [...prev, loc];
      writeStoredJson(FAVORITES_KEY, next);
      return next;
    });
  };

  createEffect(
    () => true,
    () => {
      if (!urlCoords || urlMatch || typeof window === "undefined") return;
      const controller = new AbortController();
      const params = new URLSearchParams({
        lat: String(urlCoords.lat),
        lon: String(urlCoords.lon),
      });
      void fetch(`/api/location/resolve?${params.toString()}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((raw: unknown) => {
          const loc =
            raw && typeof raw === "object" ? (raw as { location?: unknown }).location : undefined;
          const parsed = locationConfigSchema.safeParse(loc);
          if (parsed.success) selectLocation(parsed.data);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!controller.signal.aborted) setResolvingUrlCoords(false);
        });
      return () => controller.abort();
    }
  );

  return { activeLocation, favorites, selectLocation, toggleFavorite, resolvingUrlCoords };
}

export function useVisibilityAndShortcuts(
  onVisible: (now: Date) => void,
  onOnlineChange: (online: boolean) => void,
  onOpenSearch: () => void
): void {
  createEffect(
    () => true,
    () => {
      if (typeof document === "undefined" || typeof window === "undefined") return;
      const handleVisibility = () => {
        if (document.visibilityState === "visible") onVisible(new Date());
      };
      const handleOnline = () => {
        onOnlineChange(true);
        onVisible(new Date());
      };
      const handleOffline = () => onOnlineChange(false);
      const handleKeyDown = (e: KeyboardEvent) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          onOpenSearch();
          return;
        }
        if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const target = e.target as HTMLElement | null;
          const tag = target?.tagName;
          if (tag !== "INPUT" && tag !== "TEXTAREA" && !target?.isContentEditable) {
            e.preventDefault();
            onOpenSearch();
          }
        }
      };

      document.addEventListener("visibilitychange", handleVisibility);
      window.addEventListener("online", handleOnline);
      window.addEventListener("offline", handleOffline);
      window.addEventListener("keydown", handleKeyDown);
      return () => {
        document.removeEventListener("visibilitychange", handleVisibility);
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", handleOffline);
        window.removeEventListener("keydown", handleKeyDown);
      };
    }
  );
}

export function formatDashboardStatusNotice(
  online: boolean,
  updated: number | null,
  refreshing: boolean,
  nowMs: number
): string | null {
  if (!online) {
    return updated
      ? `Offline · Updated ${formatRelativeAge(updated, nowMs)}`
      : "Offline · Showing saved forecast when available";
  }
  if (updated && !refreshing && nowMs - updated > STALE_CACHE_NOTICE_MS) {
    return `Updated ${formatRelativeAge(updated, nowMs)}`;
  }
  return null;
}
