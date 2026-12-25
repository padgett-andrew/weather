export type WaitUntilFn = (promise: Promise<unknown>) => void;

export interface RateLimitBinding {
  limit(options: { readonly key: string }): Promise<{ readonly success: boolean }>;
}

export interface WeatherWorkerEnv {
  readonly ASSETS?: {
    fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  };
  readonly GEMINI_API_KEY?: string;
  readonly GEMINI_MODEL?: string;
  readonly CARTO_API_KEY?: string;
  readonly NWS_USER_AGENT?: string;
  readonly AI_RATE_LIMITER?: RateLimitBinding;
  readonly TELEMETRY_RATE_LIMITER?: RateLimitBinding;
}

const requestWaitUntilMap = new WeakMap<Request, WaitUntilFn>();

export function attachRequestWaitUntil(request: Request, waitUntil: WaitUntilFn): void {
  requestWaitUntilMap.set(request, waitUntil);
}

export function getRequestWaitUntil(request?: Request): WaitUntilFn | undefined {
  return request ? requestWaitUntilMap.get(request) : undefined;
}

export function isTestEnvironment(): boolean {
  if (typeof process === "undefined") return false;
  return process.env.NODE_ENV === "test" || process.env.VITEST === "true";
}
