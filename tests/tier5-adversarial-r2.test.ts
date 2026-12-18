import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getObservations } from "@/app/api/weather/observations/route";
import {
  createAiInterpreterController,
  FRIENDLY_AI_ERROR,
  type AiInterpreterFetch,
  type AiInterpreterTargets,
  type QaTurn,
} from "@/lib/ai-interpreter-controller";
import type { LocationConfig } from "@/lib/config/locations";
import type { ObservationsApiResponse } from "@/lib/types/dashboard";
import { buildMeteorologicalSnapshot, type AiBriefing } from "@/services/ai-context";
import { clearAllServerCaches } from "@/services/server-cache";

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createDeferredFetch() {
  const pending: Array<{ deferred: Deferred<Response>; signal?: AbortSignal | null }> = [];
  const fetchImpl: AiInterpreterFetch = (_url, init) => {
    const deferred = createDeferred<Response>();
    pending.push({ deferred, signal: init?.signal });
    return deferred.promise;
  };
  return { pending, fetchImpl };
}

function createMockAiState() {
  const state = {
    briefing: null as AiBriefing | null,
    briefingLoading: false,
    qaLoading: false,
    error: null as string | null,
    question: "draft question",
    history: [] as QaTurn[],
  };
  const targets: AiInterpreterTargets = {
    setBriefing: (v) => { state.briefing = v; },
    setBriefingLoading: (v) => { state.briefingLoading = v; },
    setQaLoading: (v) => { state.qaLoading = v; },
    setError: (v) => { state.error = v; },
    setQuestion: (v) => { state.question = v; },
    setHistory: (v) => { state.history = v; },
  };
  return { state, targets };
}

const SAMPLE_BRIEFING: AiBriefing = {
  bottomLine: "Minneapolis clipper snow through midnight.",
  confidenceAndSpread: "High agreement on 2 inches.",
  hazardsAndTiming: "Slick roads after sunset.",
  whatToWatch: "North-south band shift.",
  suggestedQuestions: ["Will roads refreeze?"],
};

const MIAMI_NO_STATIONS: LocationConfig = {
  id: "miami-fl", name: "Miami", state: "FL", lat: 25.7617, lon: -80.1918,
  timezone: "America/New_York", nwsOffice: "MFL", nwsGridX: 110, nwsGridY: 50,
  nexradSite: "KAMX", stations: [],
};

describe("Tier 5 Adversarial Hardening (Iteration 2) — C2-R2-1 & C2-R2-2", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearAllServerCaches();
  });

  it("C2-R2-1: /api/weather/observations skips Minneapolis stations for non-Minneapolis coords without stations while keeping NWS alerts live", async () => {
    const calledUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("/alerts/active")) {
        return Response.json({
          features: [
            {
              id: "urn:oid:miami-heat-1",
              geometry: null,
              properties: {
                event: "Heat Advisory",
                severity: "Moderate",
                headline: "Heat Advisory issued for Miami-Dade County",
                description: "Heat index values up to 107 expected.",
                instruction: "Drink plenty of fluids.",
                onset: "2026-07-15T15:00:00Z",
                expires: "2026-07-15T23:00:00Z",
                senderName: "NWS Miami FL",
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected upstream fetch: ${url}`);
    });

    const res = await getObservations(
      new Request("http://localhost/api/weather/observations?lat=25.7617&lon=-80.1918&tz=America/New_York")
    );
    expect(res.status).toBe(200);

    for (const mplsCode of ["KMSP", "KMIC", "KSTP", "KFCM"]) {
      expect(calledUrls.some((u) => u.includes(`/stations/${mplsCode}`))).toBe(false);
    }
    expect(calledUrls).toContain("https://api.weather.gov/alerts/active?point=25.7617,-80.1918");

    const body = (await res.json()) as ObservationsApiResponse;
    expect(body.observations).toEqual([]);
    expect(body.spread.primaryStationId).toBe("");
    expect(body.spread.totalStations).toBe(0);
    expect(body.spread.reportingStations).toBe(0);
    expect(body.degradedSources).toContain("NWS Observation Stations (unavailable)");
    expect(body.alerts).toHaveLength(1);
    expect(body.alerts[0]?.event).toBe("Heat Advisory");

    const snap = buildMeteorologicalSnapshot({
      location: MIAMI_NO_STATIONS,
      observations: body,
      ensemble: null,
      models: null,
      afd: null,
      convective: null,
      degradedSources: body.degradedSources,
    });
    expect(snap).toContain("LOCATION: Miami, FL");
    expect(snap).toContain("NWS Observation Stations (unavailable)");
    expect(snap).toContain("Heat Advisory");
    expect(snap).not.toMatch(/kmsp|kmic|kstp|kfcm|minneapolis/i);
  });

  it("C2-R2-1: default no-query /api/weather/observations still fetches KMSP, KMIC, KSTP, KFCM", async () => {
    const calledUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("/alerts/active")) return Response.json({ features: [] });
      return Response.json({
        properties: {
          timestamp: "2026-12-17T12:00:00Z",
          textDescription: "Clear",
          temperature: { value: -5.0 },
          dewpoint: { value: -10.0 },
          windSpeed: { value: 12.0, unitCode: "wmoUnit:km_h-1" },
          windGust: { value: null },
          windDirection: { value: 300 },
          seaLevelPressure: { value: 102000 },
          visibility: { value: 16093 },
        },
      });
    });

    const res = await getObservations(new Request("http://localhost/api/weather/observations"));
    expect(res.status).toBe(200);

    for (const mplsCode of ["KMSP", "KMIC", "KSTP", "KFCM"]) {
      expect(calledUrls.some((u) => u.includes(`/stations/${mplsCode}/observations/latest`))).toBe(true);
    }

    const body = (await res.json()) as ObservationsApiResponse;
    expect(body.observations.map((o) => o.stationId)).toEqual(["KMSP", "KMIC", "KSTP", "KFCM"]);
    expect(body.spread.primaryStationId).toBe("KMSP");
    expect(body.spread.totalStations).toBe(4);
    expect(body.degradedSources).toEqual([]);
  });

  it("C2-R2-2: briefing requests abort on location switch and ignore stale settlements or rejections", async () => {
    const { state, targets } = createMockAiState();
    const { pending, fetchImpl } = createDeferredFetch();
    const controller = createAiInterpreterController(targets, fetchImpl);

    const mplsTarget = { lat: 44.9778, lon: -93.265, office: "MPX", timezone: "America/Chicago" };
    const denverTarget = { lat: 39.7392, lon: -104.9903, office: "BOU", timezone: "America/Denver" };

    const p1 = controller.generateBriefing(mplsTarget);
    expect(state.briefingLoading).toBe(true);
    expect(pending[0]?.signal?.aborted).toBe(false);

    controller.resetForLocation();
    expect(pending[0]?.signal?.aborted).toBe(true);
    expect([state.briefingLoading, state.question, state.briefing, state.error]).toEqual([
      false, "", null, null,
    ]);

    pending[0]!.deferred.resolve(Response.json({ briefing: SAMPLE_BRIEFING }));
    expect(await p1).toBe(false);
    expect([state.briefing, state.error, state.briefingLoading]).toEqual([null, null, false]);

    const p2 = controller.generateBriefing(mplsTarget);
    controller.resetForLocation();
    pending[1]!.deferred.reject(new Error("Connection reset"));
    expect(await p2).toBe(false);
    expect([state.error, state.briefingLoading]).toEqual([null, false]);

    // Active (non-superseded) failure still reports friendly error
    const p3 = controller.generateBriefing(denverTarget);
    pending[2]!.deferred.reject(new Error("Upstream 502"));
    expect(await p3).toBe(false);
    expect(state.error).toBe(FRIENDLY_AI_ERROR);
    expect(state.briefingLoading).toBe(false);
  });

  it("C2-R2-2: Q&A cross-city race keeps only Denver history when Minneapolis settles after Denver", async () => {
    const { state, targets } = createMockAiState();
    const { pending, fetchImpl } = createDeferredFetch();
    const controller = createAiInterpreterController(targets, fetchImpl);

    const mplsTarget = { lat: 44.9778, lon: -93.265, office: "MPX", timezone: "America/Chicago" };
    const denverTarget = { lat: 39.7392, lon: -104.9903, office: "BOU", timezone: "America/Denver" };

    const pMpls = controller.askQuestion("Snow tonight?", mplsTarget, []);
    expect(state.qaLoading).toBe(true);
    expect(pending[0]?.signal?.aborted).toBe(false);

    controller.resetForLocation();
    expect(pending[0]?.signal?.aborted).toBe(true);
    expect([state.qaLoading, state.history]).toEqual([false, []]);

    const pDenver = controller.askQuestion("Sun today?", denverTarget, []);
    expect(state.qaLoading).toBe(true);
    expect(pending[1]?.signal?.aborted).toBe(false);

    pending[1]!.deferred.resolve(Response.json({ answer: "Sunny and 58°F across Denver." }));
    expect(await pDenver).toBe(true);
    expect(state.qaLoading).toBe(false);

    pending[0]!.deferred.resolve(Response.json({ answer: "Minneapolis gets 4 inches of snow." }));
    expect(await pMpls).toBe(false);

    expect(state.history).toEqual([
      { role: "user", text: "Sun today?" },
      { role: "assistant", text: "Sunny and 58°F across Denver." },
    ]);
    expect(JSON.stringify(state.history)).not.toMatch(/minneapolis|snow/i);
    expect(state.error).toBeNull();
  });

  it("C2-R2-2: abortAll() aborts active briefing and Q&A controllers and AiInterpreter wires lifecycle hooks", async () => {
    const { state, targets } = createMockAiState();
    const { pending, fetchImpl } = createDeferredFetch();
    const controller = createAiInterpreterController(targets, fetchImpl);

    const seattleTarget = { lat: 47.6062, lon: -122.3321, office: "SEW", timezone: "America/Los_Angeles" };
    const pBrief = controller.generateBriefing(seattleTarget);
    const pQa = controller.askQuestion("Windy?", seattleTarget, []);
    expect([pending[0]?.signal?.aborted, pending[1]?.signal?.aborted]).toEqual([false, false]);

    controller.abortAll();
    expect([pending[0]?.signal?.aborted, pending[1]?.signal?.aborted]).toEqual([true, true]);

    pending[0]!.deferred.resolve(Response.json({ briefing: SAMPLE_BRIEFING }));
    pending[1]!.deferred.resolve(Response.json({ answer: "Breezy near Puget Sound." }));
    expect(await pBrief).toBe(false);
    expect(await pQa).toBe(false);
    expect(state.briefing).toBeNull();
    expect(state.history).toEqual([{ role: "user", text: "Windy?" }]);
    expect(state.error).toBeNull();

    const aiSrc = fs.readFileSync(
      path.resolve(import.meta.dirname, "..", "src/components/AiInterpreter.tsx"),
      "utf8"
    );
    expect(aiSrc).toContain("createAiInterpreterController");
    expect(aiSrc).toMatch(
      /createEffect\(\s*\(\) => props\.location\.id,\s*\(\) => \{\s*controller\.resetForLocation\(\);/
    );
    expect(aiSrc).toMatch(/onCleanup\(\(\) => controller\.abortAll\(\)\)/);
  });
});
