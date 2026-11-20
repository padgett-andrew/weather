import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getAfd } from "@/app/api/weather/afd/route";
import { GET as getConvective } from "@/app/api/weather/convective/route";
import { GET as getEnsemble } from "@/app/api/weather/ensemble/route";
import { GET as getModels } from "@/app/api/weather/models/route";
import { GET as getObservations } from "@/app/api/weather/observations/route";

describe("weather API route handlers (mocked upstream fetch)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects out-of-bounds coordinates with 400", async () => {
    const res = await getEnsemble(
      new Request("http://localhost/api/weather/ensemble?lat=99&lon=200")
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("Invalid coordinates");
  });

  it("handles partial failure in /api/weather/observations cleanly", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/stations/KMSP/")) {
        return new Response(
          JSON.stringify({
            properties: {
              timestamp: "2026-11-20T14:53:00Z",
              textDescription: "Light Snow",
              temperature: { value: -2.0 },
              dewpoint: { value: -4.0 },
              windSpeed: { value: 18.0, unitCode: "wmoUnit:km_h-1" },
              windGust: { value: 30.0, unitCode: "wmoUnit:km_h-1" },
              windDirection: { value: 310 },
              seaLevelPressure: { value: 101200 },
              visibility: { value: 4828 },
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes("/alerts/active")) {
        return new Response(JSON.stringify({ features: [] }), { status: 200 });
      }
      return new Response("Upstream error", { status: 503 });
    });

    const res = await getObservations(
      new Request("http://localhost/api/weather/observations")
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=180");

    const data = (await res.json()) as {
      observations: { stationId: string; status: string; tempF: number | null }[];
      spread: { reportingStations: number; totalStations: number };
      degradedSources: string[];
    };

    expect(data.spread.reportingStations).toBe(1);
    expect(data.spread.totalStations).toBe(4);
    expect(data.observations[0].stationId).toBe("KMSP");
    expect(data.observations[0].tempF).toBe(28.4);
    expect(data.degradedSources.length).toBe(3);
  });

  it("degrades gracefully in /api/weather/afd when NWS is unavailable", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("Service Unavailable", { status: 503 })
    );

    const res = await getAfd(new Request("http://localhost/api/weather/afd"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      afd: unknown;
      degradedSources: string[];
    };
    expect(data.afd).toBeNull();
    expect(data.degradedSources[0]).toContain("NWS MPX AFD");
  });

  it("returns NEXRAD frames even when IEM/SPC JSON endpoints fail", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("timeout"));

    const res = await getConvective(
      new Request("http://localhost/api/weather/convective")
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=300");

    const data = (await res.json()) as {
      nexradFrames: unknown[];
      degradedSources: string[];
    };
    expect(data.nexradFrames.length).toBe(11);
    expect(data.degradedSources.length).toBe(3);
  });

  it("returns valid winter analysis from /api/weather/models with mocked Open-Meteo", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            timezone: "America/Chicago",
            hourly: {
              time: ["2026-11-20T00:00", "2026-11-20T01:00"],
              temperature_2m: [-3.0, -4.0],
              precipitation: [1.0, 2.0],
              rain: [0, 0],
              showers: [0, 0],
              snowfall: [1.2, 2.4],
              pressure_msl: [1014, 1013],
              wind_gusts_10m: [25, 30],
              cape: [0, 0],
              temperature_850hPa: [-10, -11],
              freezing_level_height: [0, 0],
            },
          }),
          { status: 200 }
        )
    );

    const res = await getModels(
      new Request("http://localhost/api/weather/models")
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=900");

    const data = (await res.json()) as {
      models: { status: string }[];
      winter: { dominantPType: string; estimatedSlr: number | null } | null;
    };
    expect(data.models.every((m) => m.status === "ok")).toBe(true);
    expect(data.winter?.dominantPType).toBe("all-snow");
    expect(data.winter?.estimatedSlr).toBeGreaterThan(10);
  });
});
