export interface FetchOptions {
  readonly timeoutMs?: number;
  readonly headers?: Record<string, string>;
}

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

export function getNwsUserAgent(): string {
  return (
    process.env.NWS_USER_AGENT?.trim() ||
    "(mpls-weather-dashboard, personal-use@localhost)"
  );
}

export async function fetchJson<T = unknown>(
  provider: string,
  url: string,
  options: FetchOptions = {}
): Promise<T> {
  const { timeoutMs = 8000, headers = {} } = options;

  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        Accept: "application/json",
        ...headers,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error";
    throw new ProviderError(provider, `Request failed: ${msg}`);
  }

  if (!res.ok) {
    throw new ProviderError(
      provider,
      `HTTP ${res.status} ${res.statusText}`,
      res.status
    );
  }

  try {
    return (await res.json()) as T;
  } catch {
    throw new ProviderError(provider, "Invalid JSON payload", res.status);
  }
}
