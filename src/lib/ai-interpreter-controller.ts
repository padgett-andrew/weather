import type { AiBriefing } from "@/lib/types/weather";

export interface QaTurn {
  readonly role: "user" | "assistant";
  readonly text: string;
}

export interface AiLocationTarget {
  readonly lat: number;
  readonly lon: number;
  readonly office?: string;
  readonly timezone?: string;
  readonly stations?: readonly string[];
}

export interface AiInterpreterTargets {
  readonly setBriefing: (value: AiBriefing | null) => void;
  readonly setBriefingLoading: (value: boolean) => void;
  readonly setQaLoading: (value: boolean) => void;
  readonly setError: (value: string | null) => void;
  readonly setQuestion: (value: string) => void;
  readonly setHistory: (value: QaTurn[]) => void;
}

export type AiInterpreterFetch = (input: string, init?: RequestInit) => Promise<Response>;

export const FRIENDLY_AI_ERROR = "Couldn’t generate a response right now.";
export const AI_RATE_LIMIT_ERROR = "Too many requests right now. Try again in a few minutes.";
export const AI_UNAVAILABLE_ERROR = "Forecast Q&A is temporarily unavailable.";

function buildLocationPayload(target: AiLocationTarget): Record<string, unknown> {
  return {
    lat: target.lat,
    lon: target.lon,
    ...(target.office ? { office: target.office } : {}),
    ...(target.timezone ? { timezone: target.timezone } : {}),
    ...(target.stations && target.stations.length > 0
      ? { stations: target.stations.slice(0, 4) }
      : {}),
  };
}

function buildBriefingUrl(target: AiLocationTarget): string {
  const params = new URLSearchParams({
    lat: String(target.lat),
    lon: String(target.lon),
  });
  if (target.office) params.set("office", target.office);
  if (target.timezone) params.set("tz", target.timezone);
  if (target.stations && target.stations.length > 0) {
    params.set("stations", target.stations.slice(0, 4).join(","));
  }
  return `/api/weather/briefing?${params.toString()}`;
}

function formatAiStatusError(res: Response): string {
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get("Retry-After") ?? "");
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      const mins = Math.max(1, Math.ceil(retryAfter / 60));
      return `Too many requests right now. Try again in about ${mins} ${mins === 1 ? "minute" : "minutes"}.`;
    }
    return AI_RATE_LIMIT_ERROR;
  }
  if (res.status === 503) {
    return AI_UNAVAILABLE_ERROR;
  }
  return FRIENDLY_AI_ERROR;
}

/**
 * Coordinates location-scoped AI briefing and Q&A requests with a monotonic
 * generation counter and separate AbortControllers so location switches or
 * unmounts never let stale responses or errors overwrite the active city.
 */
export function createAiInterpreterController(
  targets: AiInterpreterTargets,
  fetchImpl: AiInterpreterFetch = (input, init) => fetch(input, init)
) {
  let locationGen = 0;
  let briefingController: AbortController | null = null;
  let qaController: AbortController | null = null;

  function abortAll(): void {
    briefingController?.abort();
    briefingController = null;
    qaController?.abort();
    qaController = null;
  }

  function resetForLocation(): void {
    locationGen += 1;
    abortAll();
    targets.setBriefing(null);
    targets.setHistory([]);
    targets.setError(null);
    targets.setQuestion("");
    targets.setBriefingLoading(false);
    targets.setQaLoading(false);
  }

  function postInterpret(payload: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
    return fetchImpl("/api/weather/interpret", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
  }

  async function generateBriefing(target: AiLocationTarget): Promise<boolean> {
    const gen = locationGen;
    briefingController?.abort();
    const controller = new AbortController();
    briefingController = controller;
    targets.setBriefingLoading(true);
    targets.setError(null);

    const isCurrent = () => gen === locationGen && briefingController === controller;
    try {
      const res = await fetchImpl(buildBriefingUrl(target), {
        method: "GET",
        signal: controller.signal,
      });
      if (!isCurrent()) return false;
      if (!res.ok) {
        targets.setError(formatAiStatusError(res));
        return false;
      }
      const data = (await res.json().catch(() => ({}))) as { briefing?: AiBriefing };
      if (!isCurrent()) return false;
      if (!data.briefing) {
        targets.setError(FRIENDLY_AI_ERROR);
        return false;
      }
      targets.setBriefing(data.briefing);
      return true;
    } catch {
      if (!isCurrent() || controller.signal.aborted) return false;
      targets.setError(FRIENDLY_AI_ERROR);
      return false;
    } finally {
      if (isCurrent()) {
        briefingController = null;
        targets.setBriefingLoading(false);
      }
    }
  }

  async function askQuestion(
    promptText: string,
    target: AiLocationTarget,
    currentHistory: readonly QaTurn[]
  ): Promise<boolean> {
    const trimmed = promptText.trim();
    if (!trimmed) return false;

    const gen = locationGen;
    qaController?.abort();
    const controller = new AbortController();
    qaController = controller;

    const nextHistory: QaTurn[] = [...currentHistory, { role: "user", text: trimmed }];
    targets.setHistory(nextHistory);
    targets.setQuestion("");
    targets.setQaLoading(true);
    targets.setError(null);

    const isCurrent = () => gen === locationGen && qaController === controller;
    try {
      const res = await postInterpret(
        {
          mode: "qa",
          ...buildLocationPayload(target),
          question: trimmed,
          history: currentHistory.slice(-4),
        },
        controller.signal
      );
      if (!isCurrent()) return false;
      if (!res.ok) {
        targets.setError(formatAiStatusError(res));
        return false;
      }
      const data = (await res.json().catch(() => ({}))) as { answer?: string };
      if (!isCurrent()) return false;
      if (!data.answer) {
        targets.setError(FRIENDLY_AI_ERROR);
        return false;
      }
      targets.setHistory([...nextHistory, { role: "assistant", text: data.answer }]);
      return true;
    } catch {
      if (!isCurrent() || controller.signal.aborted) return false;
      targets.setError(FRIENDLY_AI_ERROR);
      return false;
    } finally {
      if (isCurrent()) {
        qaController = null;
        targets.setQaLoading(false);
      }
    }
  }

  return { resetForLocation, generateBriefing, askQuestion, abortAll };
}
