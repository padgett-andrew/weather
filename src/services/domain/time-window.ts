/**
 * Pure local/UTC time-window helpers for anchoring hourly weather series to the
 * current hour instead of index 0 (00:00 local midnight from Open-Meteo).
 * Zero Node-only dependencies — safe for both Cloudflare Workers and browser.
 */

export interface TimeWindowOptions {
  readonly timezone?: string;
  readonly now?: Date;
  readonly nowIso?: string;
  readonly clampToEnd?: boolean;
}

const WALL_CLOCK_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}):\d{2}(?::\d{2})?$/;
const HOUR_PREFIX_RE = /^(\d{4}-\d{2}-\d{2}T\d{2})/;
const STALE_CLAMP_WINDOW_MS = 24 * 3_600_000;

/**
 * Formats a Date as a local wall-clock hour key (`"YYYY-MM-DDTHH:00"`) in the
 * specified IANA timezone, falling back to UTC if the timezone is omitted or invalid.
 */
function formatLocalHourKey(timezone: string | undefined, now: Date): string {
  const tz = timezone?.trim();
  if (tz) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: tz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        hourCycle: "h23",
      }).formatToParts(now);

      const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
      const year = get("year");
      const month = get("month");
      const day = get("day");
      const rawHour = get("hour");
      if (year && month && day && rawHour) {
        const hour = rawHour === "24" ? "00" : rawHour.padStart(2, "0");
        return `${year}-${month}-${day}T${hour}:00`;
      }
    } catch {
      // Invalid IANA timezone — fall through to UTC
    }
  }
  return `${now.toISOString().slice(0, 13)}:00`;
}

function normalizeHourKey(ts: string | undefined): string | null {
  if (!ts) return null;
  const match = HOUR_PREFIX_RE.exec(ts);
  return match ? `${match[1]}:00` : null;
}

function parseWallClockUtcMs(key: string): number {
  return Date.parse(`${key}:00Z`);
}

interface ResolvedTarget {
  readonly key: string;
  /** 0 for normal hours or the first DST fall-back hour; 1 for the repeated fall-back hour. */
  readonly occurrence: 0 | 1;
}

function resolveTarget(options?: TimeWindowOptions): ResolvedTarget | null {
  const rawIso = options?.nowIso?.trim();
  if (rawIso) {
    const wall = WALL_CLOCK_RE.exec(rawIso);
    if (wall) return { key: `${wall[1]}:00`, occurrence: 0 };
    const parsed = new Date(rawIso);
    if (!Number.isNaN(parsed.getTime())) {
      const key = formatLocalHourKey(options?.timezone, parsed);
      const prevKey = formatLocalHourKey(options?.timezone, new Date(parsed.getTime() - 3_600_000));
      return { key, occurrence: prevKey === key ? 1 : 0 };
    }
  }
  if (options?.now) {
    const key = formatLocalHourKey(options.timezone, options.now);
    const prevKey = formatLocalHourKey(
      options.timezone,
      new Date(options.now.getTime() - 3_600_000)
    );
    return { key, occurrence: prevKey === key ? 1 : 0 };
  }
  return null;
}

function shouldClampPastEnd(targetKey: string, lastKey: string, clampToEnd?: boolean): boolean {
  if (clampToEnd) return true;
  const deltaMs = parseWallClockUtcMs(targetKey) - parseWallClockUtcMs(lastKey);
  return Number.isFinite(deltaMs) && deltaMs > 0 && deltaMs <= STALE_CLAMP_WINDOW_MS;
}

function scanMatchingHourIndex(
  times: readonly string[],
  targetKey: string,
  occurrence: 0 | 1
): number {
  let matchedIdx = 0;
  let exactMatches = 0;
  for (let i = 0; i < times.length; i++) {
    const key = normalizeHourKey(times[i]);
    if (!key) continue;
    if (key < targetKey) {
      matchedIdx = i;
    } else if (key === targetKey) {
      matchedIdx = i;
      if (exactMatches >= occurrence) break;
      exactMatches += 1;
    } else {
      break;
    }
  }
  return matchedIdx;
}

/**
 * Resolves the index in an ordered Open-Meteo `times` array corresponding to the
 * active hour (`[now, now+1h)`), accurately handling DST fall-back repeated hours.
 *
 * When `now` is slightly past `lastKey` (<= 24h stale series), clamps to `times.length - 1`.
 * When `now` is omitted or far outside the series range (e.g., historical test fixtures),
 * falls back safely to `0` so callers never receive an empty slice.
 */
export function findCurrentHourIndex(
  times: readonly string[],
  options?: TimeWindowOptions
): number {
  if (times.length === 0) return 0;

  const firstKey = normalizeHourKey(times[0]);
  const lastKey = normalizeHourKey(times[times.length - 1]);
  if (!firstKey || !lastKey) return 0;

  const target = resolveTarget(options);
  if (!target || target.key <= firstKey) return 0;
  if (target.key > lastKey) {
    return shouldClampPastEnd(target.key, lastKey, options?.clampToEnd) ? times.length - 1 : 0;
  }

  return scanMatchingHourIndex(times, target.key, target.occurrence);
}

/**
 * Resolves the index of today's local calendar date inside a `daily` array so
 * midnight SWR rollovers don't mislabel yesterday's `daily[0]` as Today.
 * Falls back safely to `0` when `now` isn't provided or isn't in `daily`.
 */
export function findTodayDailyIndex(
  daily: readonly { readonly date: string }[],
  options?: TimeWindowOptions
): number {
  if (daily.length === 0) return 0;
  const target = resolveTarget(options);
  if (!target) return 0;
  const todayDate = target.key.slice(0, 10);
  const idx = daily.findIndex((d) => d.date === todayDate);
  return Math.max(idx, 0);
}

/**
 * Selects today's daily forecast point matching the local calendar date,
 * falling back to `daily[0]` for historical test fixtures.
 */
export function selectTodayForecast<T extends { readonly date: string }>(
  daily: readonly T[],
  options?: TimeWindowOptions
): T | null {
  if (daily.length === 0) return null;
  const idx = findTodayDailyIndex(daily, options);
  return daily[idx] ?? daily[0] ?? null;
}

/**
 * Slices a forward rolling window of `hours` elements anchored at the current hour.
 */
export function sliceRollingWindow<T>(
  items: readonly T[],
  times: readonly string[],
  hours: number,
  options?: TimeWindowOptions
): T[] {
  if (items.length === 0 || hours <= 0) return [];
  const startIdx = findCurrentHourIndex(times, options);
  return items.slice(startIdx, startIdx + hours);
}

/**
 * Selects the hourly forecast point for the current local/UTC hour.
 */
export function selectCurrentHourlyPoint<T extends { readonly validTime: string }>(
  hourly: readonly T[],
  options?: TimeWindowOptions
): T | null {
  if (hourly.length === 0) return null;
  const idx = findCurrentHourIndex(
    hourly.map((h) => h.validTime),
    options
  );
  return hourly[idx] ?? hourly[0] ?? null;
}
