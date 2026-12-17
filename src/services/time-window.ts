/**
 * Pure local/UTC time-window helpers for anchoring hourly weather series to the
 * current hour instead of index 0 (00:00 local midnight from Open-Meteo).
 * Zero Node-only dependencies — safe for both Cloudflare Workers and browser.
 */

export interface TimeWindowOptions {
  readonly timezone?: string;
  readonly now?: Date;
  readonly nowIso?: string;
}

const WALL_CLOCK_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}):\d{2}(?::\d{2})?$/;
const HOUR_PREFIX_RE = /^(\d{4}-\d{2}-\d{2}T\d{2})/;

/**
 * Formats a Date as a local wall-clock hour key (`"YYYY-MM-DDTHH:00"`) in the
 * specified IANA timezone, falling back to UTC if the timezone is omitted or invalid.
 */
export function formatLocalHourKey(timezone?: string, now: Date = new Date()): string {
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

      const get = (type: Intl.DateTimeFormatPartTypes) =>
        parts.find((p) => p.type === type)?.value;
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

function resolveTargetHourKey(options?: TimeWindowOptions): string {
  const rawIso = options?.nowIso?.trim();
  if (rawIso) {
    const wall = WALL_CLOCK_RE.exec(rawIso);
    if (wall) return `${wall[1]}:00`;
    const parsed = new Date(rawIso);
    if (!Number.isNaN(parsed.getTime())) {
      return formatLocalHourKey(options?.timezone, parsed);
    }
  }
  return formatLocalHourKey(options?.timezone, options?.now);
}

/**
 * Resolves the index in an ordered Open-Meteo `times` array corresponding to the
 * active hour (`[now, now+1h)`), never defaulting to `00:00` midnight when `now`
 * falls within the series range.
 *
 * When `now` is outside the series range (e.g., historical test fixtures),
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

  const targetKey = resolveTargetHourKey(options);
  if (targetKey <= firstKey || targetKey > lastKey) return 0;

  let matchedIdx = 0;
  for (let i = 0; i < times.length; i++) {
    const key = normalizeHourKey(times[i]);
    if (!key) continue;
    if (key <= targetKey) {
      matchedIdx = i;
    } else {
      break;
    }
  }
  return matchedIdx;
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
