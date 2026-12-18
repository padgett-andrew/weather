import { afterEach, describe, expect, it, vi } from "vitest";
import { dynamic, GET } from "@/app/api/health/route";

describe("/api/health route", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exports dynamic = 'force-dynamic' for live container healthchecks", () => {
    expect(dynamic).toBe("force-dynamic");
  });

  it("returns 200 OK with Cache-Control: no-store and zero external network calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(fetchSpy).not.toHaveBeenCalled();

    const body = (await res.json()) as {
      status: string;
      location: string;
      nwsOffice: string;
      nexradSite: string;
      stations: string[];
      fetchedAt: string;
    };

    expect(body.status).toBe("ok");
    expect(body.location).toBe("minneapolis-mn");
    expect(body.nwsOffice).toBe("MPX");
    expect(body.nexradSite).toBe("KMPX");
    expect(body.stations).toEqual(["KMSP", "KMIC", "KSTP", "KFCM"]);
    expect(Number.isNaN(Date.parse(body.fetchedAt))).toBe(false);
  });
});
