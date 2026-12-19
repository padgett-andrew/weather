export type WaitUntilFn = (promise: Promise<unknown>) => void;

const requestWaitUntilMap = new WeakMap<Request, WaitUntilFn>();
const requestClientIpMap = new WeakMap<Request, string>();

export function attachRequestWaitUntil(request: Request, waitUntil: WaitUntilFn): void {
  requestWaitUntilMap.set(request, waitUntil);
}

export function getRequestWaitUntil(request?: Request): WaitUntilFn | undefined {
  return request ? requestWaitUntilMap.get(request) : undefined;
}

export function attachRequestClientIp(request: Request, ip: string): void {
  if (ip) requestClientIpMap.set(request, ip);
}

export function getRequestClientIp(request?: Request): string | undefined {
  return request ? requestClientIpMap.get(request) : undefined;
}

export function isTestEnvironment(): boolean {
  return process.env.NODE_ENV === "test" || process.env.VITEST === "true";
}
