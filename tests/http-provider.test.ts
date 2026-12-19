import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJson, getNwsUserAgent, ProviderError } from "@/providers/http";

describe("providers/http helpers", () => {
  const originalUa = process.env.NWS_USER_AGENT;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalUa === undefined) delete process.env.NWS_USER_AGENT;
    else process.env.NWS_USER_AGENT = originalUa;
  });

  it("returns default NWS User-Agent when env var is unset or blank and honors trimmed override", () => {
    delete process.env.NWS_USER_AGENT;
    expect(getNwsUserAgent()).toBe("(mpls-weather-dashboard, personal-use@localhost)");

    process.env.NWS_USER_AGENT = "   ";
    expect(getNwsUserAgent()).toBe("(mpls-weather-dashboard, personal-use@localhost)");

    process.env.NWS_USER_AGENT = "  (home-weather, me@example.com)  ";
    expect(getNwsUserAgent()).toBe("(home-weather, me@example.com)");
  });

  it("parses JSON on 200 OK and merges custom headers", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, count: 3 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const data = await fetchJson<{ ok: boolean; count: number }>(
      "nws",
      "https://api.weather.gov/test",
      { headers: { "User-Agent": "(test, test@localhost)" } }
    );

    expect(data).toEqual({ ok: true, count: 3 });
    const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>).Accept).toBe("application/json");
    expect((init.headers as Record<string, string>)["User-Agent"]).toBe("(test, test@localhost)");
  });

  it("throws ProviderError with HTTP status on non-2xx responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("Service Unavailable", {
        status: 503,
        statusText: "Service Unavailable",
      })
    );

    await expect(fetchJson("nws", "https://api.weather.gov/fail")).rejects.toMatchObject({
      name: "ProviderError",
      provider: "nws",
      status: 503,
    });
  });

  it("throws ProviderError on network failure and invalid JSON payloads", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("ECONNRESET"));

    await expect(fetchJson("open-meteo", "https://api.open-meteo.com/fail")).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ProviderError &&
        err.provider === "open-meteo" &&
        err.status === undefined &&
        err.message.includes("ECONNRESET")
    );

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("not-json", { status: 200 }));

    await expect(
      fetchJson("open-meteo", "https://api.open-meteo.com/bad-json")
    ).rejects.toMatchObject({
      name: "ProviderError",
      provider: "open-meteo",
      status: 200,
      message: "Invalid JSON payload",
    });
  });

  it("retries once on transient 429/503 responses and succeeds when upstream recovers", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("Rate limited", { status: 429 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ recovered: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    const data = await fetchJson<{ recovered: boolean }>("nws", "https://api.weather.gov/retry");
    expect(data).toEqual({ recovered: true });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
