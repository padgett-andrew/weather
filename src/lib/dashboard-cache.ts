import type {
  AfdApiResponse,
  AlertsApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  EnsembleApiResponse,
  ForecastApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
  WinterMapApiResponse,
} from "@/lib/types/dashboard";

export interface CachedDashboardSnapshot {
  readonly savedAt: number;
  readonly alerts: AlertsApiResponse | null;
  readonly observations: ObservationsApiResponse | null;
  readonly forecast: ForecastApiResponse | null;
  readonly ensemble: EnsembleApiResponse | null;
  readonly models: ModelsApiResponse | null;
  readonly afd: AfdApiResponse | null;
  readonly convective: ConvectiveApiResponse | null;
  readonly winterMap: WinterMapApiResponse | null;
  readonly climate: ClimateApiResponse | null;
}

export type DashboardSnapshotPatch = Partial<Omit<CachedDashboardSnapshot, "savedAt">>;

const CACHE_PREFIX = "weather:swr-cache:v2:";
const INDEX_KEY = "weather:swr-cache-index:v2";
const MAX_CACHED_LOCATIONS = 5;
const DEFAULT_MAX_AGE_MS = 24 * 60 * 60_000;

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readIndex(storage: Storage): string[] {
  try {
    const raw = storage.getItem(INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function recordLocationInIndex(storage: Storage, locId: string): void {
  try {
    const next = [locId, ...readIndex(storage).filter((id) => id !== locId)];
    const evicted = next.slice(MAX_CACHED_LOCATIONS);
    for (const oldId of evicted) {
      storage.removeItem(`${CACHE_PREFIX}${oldId}`);
    }
    storage.setItem(INDEX_KEY, JSON.stringify(next.slice(0, MAX_CACHED_LOCATIONS)));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

function isObjectRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

export function isEmptyDegradedForecast(forecast: ForecastApiResponse | null | undefined): boolean {
  return Boolean(
    forecast &&
      forecast.daily.length === 0 &&
      forecast.hourly.length === 0 &&
      forecast.degradedSources.length > 0
  );
}

export function hasUsableForecast(
  forecast: ForecastApiResponse | null | undefined
): forecast is ForecastApiResponse {
  return Boolean(
    forecast &&
      !isEmptyDegradedForecast(forecast) &&
      (forecast.daily.length > 0 || forecast.hourly.length > 0)
  );
}

export function readDashboardCache(
  locId: string,
  maxAgeMs = DEFAULT_MAX_AGE_MS,
  nowMs = Date.now()
): CachedDashboardSnapshot | null {
  const storage = getStorage();
  if (!storage || !locId) return null;
  try {
    const raw = storage.getItem(`${CACHE_PREFIX}${locId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!isObjectRecord(parsed) || typeof parsed.savedAt !== "number") return null;
    if (!Number.isFinite(parsed.savedAt) || nowMs - parsed.savedAt > maxAgeMs) return null;
    const rawForecast = (parsed.forecast as ForecastApiResponse | null) ?? null;
    return {
      savedAt: parsed.savedAt,
      alerts: (parsed.alerts as AlertsApiResponse | null) ?? null,
      observations: (parsed.observations as ObservationsApiResponse | null) ?? null,
      forecast: isEmptyDegradedForecast(rawForecast) ? null : rawForecast,
      ensemble: (parsed.ensemble as EnsembleApiResponse | null) ?? null,
      models: (parsed.models as ModelsApiResponse | null) ?? null,
      afd: (parsed.afd as AfdApiResponse | null) ?? null,
      convective: (parsed.convective as ConvectiveApiResponse | null) ?? null,
      winterMap: (parsed.winterMap as WinterMapApiResponse | null) ?? null,
      climate: (parsed.climate as ClimateApiResponse | null) ?? null,
    };
  } catch {
    return null;
  }
}

function isQuotaExceededError(err: unknown): boolean {
  if (typeof DOMException !== "undefined" && err instanceof DOMException) {
    return (
      err.name === "QuotaExceededError" ||
      err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      err.code === 22 ||
      err.code === 1014
    );
  }
  if (err && typeof err === "object") {
    const name = (err as { name?: unknown }).name;
    return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED";
  }
  return false;
}

function evictOldestCachedLocations(storage: Storage, excludeLocId: string): boolean {
  const others = readIndex(storage).filter((id) => id !== excludeLocId);
  if (others.length === 0) return false;
  const evictCount = Math.max(1, Math.floor(others.length / 2));
  const keepCount = Math.max(0, others.length - evictCount);
  const kept = others.slice(0, keepCount);
  const evicted = others.slice(keepCount);
  for (const oldId of evicted) {
    try {
      storage.removeItem(`${CACHE_PREFIX}${oldId}`);
    } catch {
      // Ignore individual removal failures
    }
  }
  try {
    storage.setItem(INDEX_KEY, JSON.stringify(kept));
  } catch {
    // Ignore index update errors prior to retry
  }
  return evicted.length > 0;
}

function resolveMergedForecast(
  existing: ForecastApiResponse | null | undefined,
  patchForecast: ForecastApiResponse | null | undefined
): ForecastApiResponse | null {
  if (patchForecast === undefined || isEmptyDegradedForecast(patchForecast)) {
    return existing ?? null;
  }
  return patchForecast;
}

function mergeDashboardSnapshot(
  existing: CachedDashboardSnapshot | null,
  patch: DashboardSnapshotPatch,
  nowMs: number
): CachedDashboardSnapshot {
  return {
    savedAt: nowMs,
    alerts: patch.alerts ?? existing?.alerts ?? null,
    observations: patch.observations ?? existing?.observations ?? null,
    forecast: resolveMergedForecast(existing?.forecast, patch.forecast),
    ensemble: patch.ensemble ?? existing?.ensemble ?? null,
    models: patch.models ?? existing?.models ?? null,
    afd: patch.afd ?? existing?.afd ?? null,
    convective: patch.convective ?? existing?.convective ?? null,
    winterMap: patch.winterMap ?? existing?.winterMap ?? null,
    climate: patch.climate ?? existing?.climate ?? null,
  };
}

export function writeDashboardCache(
  locId: string,
  patch: DashboardSnapshotPatch,
  nowMs = Date.now()
): void {
  const storage = getStorage();
  if (!storage || !locId) return;
  const existing = readDashboardCache(locId, DEFAULT_MAX_AGE_MS, nowMs);
  const merged = mergeDashboardSnapshot(existing, patch, nowMs);
  const key = `${CACHE_PREFIX}${locId}`;
  const serialized = JSON.stringify(merged);
  try {
    storage.setItem(key, serialized);
    recordLocationInIndex(storage, locId);
  } catch (err) {
    if (!isQuotaExceededError(err) || !evictOldestCachedLocations(storage, locId)) return;
    try {
      storage.setItem(key, serialized);
      recordLocationInIndex(storage, locId);
    } catch {
      // Ignore storage quota / private-mode errors after eviction retry
    }
  }
}

export function formatRelativeAge(timestampMs: number, nowMs = Date.now()): string {
  const deltaMin = Math.max(0, Math.floor((nowMs - timestampMs) / 60_000));
  if (deltaMin < 1) return "just now";
  if (deltaMin < 60) return `${deltaMin}m ago`;
  const hours = Math.floor(deltaMin / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
