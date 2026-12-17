import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/weather/interpret/route";
import {
  buildBriefingPrompt,
  buildMeteorologicalSnapshot,
  METEOROLOGIST_SYSTEM_PROMPT,
} from "@/services/ai-context";

describe("AI meteorologist interpreter", () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = originalModel;
  });

  it("serializes missing data as unavailable rather than 0", () => {
    const snap = buildMeteorologicalSnapshot({
      observations: null,
      ensemble: null,
      models: null,
      afd: null,
      convective: null,
      degradedSources: ["NWS KMIC (timeout)"],
    });

    expect(snap).toContain("Minneapolis, MN");
    expect(snap).toContain("DEGRADED_SOURCES: NWS KMIC (timeout)");
    expect(snap).toContain("[LOCAL METARs]: unavailable");
  });

  it("keeps system prompt, briefing prompt, and non-Minneapolis snapshots location-agnostic", () => {
    expect(METEOROLOGIST_SYSTEM_PROMPT).not.toMatch(/minneapolis|twin cities|nws mpx/i);
    expect(buildBriefingPrompt("LOCATION: Denver, CO (NWS BOU)")).not.toMatch(
      /minneapolis|twin cities|nws mpx/i
    );

    const denverSnap = buildMeteorologicalSnapshot({
      location: {
        id: "denver-co",
        name: "Denver",
        state: "CO",
        lat: 39.7392,
        lon: -104.9903,
        timezone: "America/Denver",
        nwsOffice: "BOU",
        nwsGridX: 62,
        nwsGridY: 60,
        nexradSite: "KFTG",
        stations: [
          {
            id: "KDEN",
            name: "Denver Intl",
            lat: 39.8561,
            lon: -104.6737,
            role: "primary",
          },
        ],
      },
      observations: {
        location: "Denver, CO",
        observations: [
          {
            stationId: "KDEN",
            stationName: "Denver Intl",
            role: "primary",
            observedAt: "2026-12-14T12:00:00Z",
            tempF: 42,
            dewpointF: 18,
            windMph: 10,
            windGustMph: null,
            windDirDeg: 270,
            pressureHpa: 1018,
            visibilityMi: 10,
            textDescription: "Clear",
            status: "ok",
          },
        ],
        spread: {
          primaryStationId: "KDEN",
          reportingStations: 1,
          totalStations: 1,
          tempMinF: 42,
          tempMaxF: 42,
          tempSpreadF: 0,
          maxGustMph: null,
        },
        alerts: [],
        degradedSources: [],
        fetchedAt: "2026-12-14T12:00:00Z",
      },
      ensemble: null,
      models: null,
      afd: {
        afd: {
          productId: "afd-bou-1",
          issuingOffice: "BOU",
          issuedAt: "2026-12-14T11:00:00Z",
          forecaster: "TEST",
          keyMessages: "Dry and breezy across the Front Range.",
          shortTerm: "Downslope warming through afternoon.",
          longTerm: null,
          discussion: null,
          aviation: null,
          sections: [],
          rawText: "Dry and breezy across the Front Range.",
        },
        degradedSources: [],
        fetchedAt: "2026-12-14T12:00:00Z",
      },
      convective: null,
      degradedSources: [],
    });

    expect(denverSnap).toContain("LOCATION: Denver, CO");
    expect(denverSnap).toContain("[LOCAL METARs]");
    expect(denverSnap).toContain("[NWS BOU AFD]");
    expect(denverSnap).not.toMatch(/minneapolis|twin cities|mpx/i);

    const barrowSnap = buildMeteorologicalSnapshot({
      location: {
        id: "barrow-ak",
        name: "Barrow",
        state: "AK",
        lat: 71.2906,
        lon: -156.7886,
        timezone: "America/Anchorage",
        nwsOffice: "AFG",
        nwsGridX: 40,
        nwsGridY: 85,
        nexradSite: "PABC",
        stations: [],
      },
      observations: null,
      ensemble: null,
      models: null,
      afd: null,
      convective: null,
      degradedSources: [],
    });

    expect(barrowSnap).toContain(
      "LOCATION: Barrow, AK (NWS AFG | NEXRAD PABC | Primary: unavailable)"
    );
    expect(barrowSnap).not.toMatch(/kmsp|minneapolis|twin cities|mpx/i);
  });

  it("returns 503 when GEMINI_API_KEY is not configured", async () => {
    delete process.env.GEMINI_API_KEY;
    const res = await POST(
      new Request("http://localhost/api/weather/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "briefing",
          snapshotText: "LOCATION: Minneapolis, MN — sample live snapshot text.",
        }),
      })
    );

    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("GEMINI_API_KEY");
    expect(body.error).toContain("server environment");
  });

  it("returns 400 when qa mode is missing a question", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const res = await POST(
      new Request("http://localhost/api/weather/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "qa",
          snapshotText: "LOCATION: Minneapolis, MN — sample live snapshot text.",
        }),
      })
    );

    expect(res.status).toBe(400);
  });

  it("calls Gemini with x-goog-api-key header and returns structured briefing JSON", async () => {
    process.env.GEMINI_API_KEY = "secret-gemini-key";
    delete process.env.GEMINI_MODEL;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      bottomLine: "Gusty northwest winds with light clipper snow.",
                      confidenceAndSpread: "75% of members bring 1-3 inches.",
                      hazardsAndTiming: "Slick roads after sunset as temps drop below 28°F.",
                      whatToWatch: "Watch whether the heavier snow band tracks north of I-94.",
                      suggestedQuestions: [
                        "Will evening roads refreeze?",
                        "Why is HRRR wetter than GFS?",
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      )
    );

    const res = await POST(
      new Request("http://localhost/api/weather/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "briefing",
          snapshotText: "LOCATION: Minneapolis, MN — sample live snapshot text.",
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as {
      briefing: { bottomLine: string; suggestedQuestions: string[] };
      model: string;
    };
    expect(body.briefing.bottomLine).toContain("clipper snow");
    expect(body.briefing.suggestedQuestions).toHaveLength(2);
    expect(body.model).toBe("gemini-3.5-flash-lite");

    const calledUrl = String(fetchSpy.mock.calls[0][0]);
    const calledInit = fetchSpy.mock.calls[0][1] as RequestInit;
    expect(calledUrl).not.toContain("secret-gemini-key");
    expect((calledInit.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      "secret-gemini-key"
    );
  });

  it("honors GEMINI_MODEL override and strips leading models/ prefix", async () => {
    process.env.GEMINI_API_KEY = "secret-gemini-key";
    process.env.GEMINI_MODEL = "models/gemini-2.5-flash";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: "Expect light snow showers through 9 PM." }],
              },
            },
          ],
        }),
        { status: 200 }
      )
    );

    const res = await POST(
      new Request("http://localhost/api/weather/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "qa",
          snapshotText: "LOCATION: Minneapolis, MN — sample live snapshot text.",
          question: "When will snow end?",
        }),
      })
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { answer: string; model: string };
    expect(body.model).toBe("gemini-2.5-flash");
    expect(body.answer).toContain("9 PM");

    const calledUrl = String(fetchSpy.mock.calls[0][0]);
    expect(calledUrl).toContain("/v1beta/models/gemini-2.5-flash:generateContent");
    expect(calledUrl).not.toContain("models%2F");
  });

  it("surfaces sanitized Gemini 400 error message without leaking the API key", async () => {
    process.env.GEMINI_API_KEY = "secret-gemini-key";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 400,
            status: "INVALID_ARGUMENT",
            message: "API key not valid: secret-gemini-key",
          },
        }),
        { status: 400 }
      )
    );

    const res = await POST(
      new Request("http://localhost/api/weather/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "briefing",
          snapshotText: "LOCATION: Minneapolis, MN — sample live snapshot text.",
        }),
      })
    );

    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("HTTP 400 (INVALID_ARGUMENT)");
    expect(body.error).toContain("[REDACTED]");
    expect(body.error).not.toContain("secret-gemini-key");
  });
});
