import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/weather/interpret/route";
import { buildMeteorologicalSnapshot } from "@/services/ai-context";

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
    expect(snap).toContain("[TWIN CITIES METARs]: unavailable");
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
