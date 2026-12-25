export interface FetchOptions {
  readonly timeoutMs?: number;
  readonly headers?: Record<string, string>;
  readonly retries?: number;
  readonly retryDelayMs?: number;
}

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_RETRY_DELAY_MS = 1500;

export class ProviderError extends Error {
  readonly provider: string;
  readonly status?: number;

  constructor(provider: string, message: string, status?: number) {
    super(message);
    this.name = "ProviderError";
    this.provider = provider;
    this.status = status;
  }
}

export function getNwsUserAgent(runtimeEnv?: { readonly NWS_USER_AGENT?: string }): string {
  const fromBinding = runtimeEnv?.NWS_USER_AGENT?.trim();
  if (fromBinding) return fromBinding;
  const fromProcess = typeof process !== "undefined" ? process.env.NWS_USER_AGENT?.trim() : "";
  return fromProcess || "(weather.apadgett.com, weather@apadgett.com)";
}

function isTestEnv(): boolean {
  if (typeof process === "undefined") return false;
  return process.env.NODE_ENV === "test" || process.env.VITEST === "true";
}

function computeBackoffDelayMs(attempt: number, baseDelayMs: number): number {
  if (isTestEnv()) return 0;
  return Math.min(MAX_RETRY_DELAY_MS, baseDelayMs * 2 ** attempt);
}

function computeRetryDelayMs(res: Response, attempt: number, baseDelayMs: number): number {
  if (isTestEnv()) return 0;
  const retryAfterRaw = res.headers.get("retry-after")?.trim();
  if (retryAfterRaw) {
    const secs = Number(retryAfterRaw);
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.min(MAX_RETRY_DELAY_MS, Math.round(secs * 1000));
    }
  }
  return computeBackoffDelayMs(attempt, baseDelayMs);
}

async function sleep(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchJson<T = unknown>(
  provider: string,
  url: string,
  options: FetchOptions = {}
): Promise<T> {
  const { timeoutMs = 8000, headers = {}, retries = 1, retryDelayMs = 250 } = options;
  const maxAttempts = Math.max(1, Math.min(3, retries + 1));

  let res!: Response;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      res = await fetch(url, {
        headers: {
          Accept: "application/json",
          ...headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (attempt < maxAttempts - 1) {
        await sleep(computeBackoffDelayMs(attempt, retryDelayMs));
        continue;
      }
      const msg = err instanceof Error ? err.message : "Network error";
      throw new ProviderError(provider, `Request failed: ${msg}`);
    }

    if (res.ok) break;
    if (attempt < maxAttempts - 1 && RETRYABLE_STATUSES.has(res.status)) {
      await res.body?.cancel().catch(() => undefined);
      await sleep(computeRetryDelayMs(res, attempt, retryDelayMs));
      continue;
    }
    await res.body?.cancel().catch(() => undefined);
    throw new ProviderError(provider, `HTTP ${res.status} ${res.statusText}`, res.status);
  }

  try {
    return (await res.json()) as T;
  } catch {
    throw new ProviderError(provider, "Invalid JSON payload", res.status);
  }
}
