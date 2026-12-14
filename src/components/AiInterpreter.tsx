"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
} from "lucide-react";
import type { LocationConfig } from "@/lib/config/locations";
import type {
  AfdApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  EnsembleApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";
import {
  buildMeteorologicalSnapshot,
  type AiBriefing,
} from "@/services/ai-context";
import { Badge } from "@/components/ui/Primitives";

interface AiInterpreterProps {
  readonly location: LocationConfig;
  readonly observations: ObservationsApiResponse | null;
  readonly ensemble: EnsembleApiResponse | null;
  readonly models: ModelsApiResponse | null;
  readonly afd: AfdApiResponse | null;
  readonly convective: ConvectiveApiResponse | null;
  readonly climate: ClimateApiResponse | null;
  readonly degradedSources: readonly string[];
  readonly dataLoading: boolean;
}

interface QaTurn {
  readonly role: "user" | "assistant";
  readonly text: string;
}

const DEFAULT_PROMPTS = [
  "Is this a boom-or-bust setup or high-confidence?",
  "What are the biggest travel or outdoor hazards today?",
  "Where do HRRR, NBM, GFS, and ECMWF disagree most?",
];

export function AiInterpreter({
  location,
  observations,
  ensemble,
  models,
  afd,
  convective,
  climate,
  degradedSources,
  dataLoading,
}: AiInterpreterProps) {
  const [briefing, setBriefing] = useState<AiBriefing | null>(null);
  const [modelUsed, setModelUsed] = useState<string | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [qaLoading, setQaLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<QaTurn[]>([]);

  useEffect(() => {
    setBriefing(null);
    setHistory([]);
    setError(null);
  }, [location.id]);

  const hasAnyData = Boolean(observations || ensemble || models || afd);

  function getSnapshotText(): string {
    return buildMeteorologicalSnapshot({
      location,
      observations,
      ensemble,
      models,
      afd,
      convective,
      climate,
      degradedSources,
    });
  }

  async function handleGenerateBriefing() {
    setBriefingLoading(true);
    setError(null);
    try {
      const snapshotText = getSnapshotText();
      const res = await fetch("/api/weather/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "briefing", snapshotText }),
      });
      const data = (await res.json()) as {
        briefing?: AiBriefing;
        model?: string;
        error?: string;
      };
      if (!res.ok || !data.briefing) {
        setError(data.error ?? `Request failed (HTTP ${res.status})`);
      } else {
        setBriefing(data.briefing);
        setModelUsed(data.model ?? null);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network error while contacting AI interpreter."
      );
    } finally {
      setBriefingLoading(false);
    }
  }

  async function handleAsk(promptText: string) {
    const trimmed = promptText.trim();
    if (!trimmed || qaLoading) return;

    const nextHistory: QaTurn[] = [...history, { role: "user", text: trimmed }];
    setHistory(nextHistory);
    setQuestion("");
    setQaLoading(true);
    setError(null);

    try {
      const snapshotText = getSnapshotText();
      const res = await fetch("/api/weather/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "qa",
          snapshotText,
          question: trimmed,
          history: history.slice(-4),
        }),
      });
      const data = (await res.json()) as {
        answer?: string;
        model?: string;
        error?: string;
      };
      if (!res.ok || !data.answer) {
        setError(data.error ?? `Request failed (HTTP ${res.status})`);
      } else {
        setHistory([
          ...nextHistory,
          { role: "assistant", text: data.answer },
        ]);
        if (data.model) setModelUsed(data.model);
      }
    } catch {
      setError("Network error while asking follow-up question.");
    } finally {
      setQaLoading(false);
    }
  }

  const chips =
    briefing && briefing.suggestedQuestions.length > 0
      ? briefing.suggestedQuestions
      : DEFAULT_PROMPTS;

  return (
    <section className="sanctuary-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-soft text-violet-bright">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-semibold tracking-tight text-text">
                AI Meteorologist Briefing &amp; Q&amp;A
              </h2>
              {modelUsed && <Badge tone="violet">{modelUsed}</Badge>}
            </div>
            <p className="text-xs text-muted">
              On-demand Gemini synthesis across live METARs, 100+ ensemble
              members, thermal profile, and NWS {location.nwsOffice} AFD
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleGenerateBriefing()}
          disabled={briefingLoading || dataLoading || !hasAnyData}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent shadow-xs transition hover:bg-accent-bright disabled:opacity-50"
        >
          {briefingLoading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Interpreting…
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              {briefing ? "Regenerate Briefing" : "Generate AI Deep-Dive"}
            </>
          )}
        </button>
      </div>

      {error && (
        <div className="mt-3.5 flex items-center gap-2 rounded-2xl border border-rose/30 bg-rose-soft px-3.5 py-2.5 text-xs text-rose-bright">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {briefing && (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <BriefingBlock title="Bottom Line" body={briefing.bottomLine} tone="accent" />
          <BriefingBlock
            title="Confidence & Boom/Bust"
            body={briefing.confidenceAndSpread}
            tone="teal"
          />
          <BriefingBlock
            title="Hazards & Timing"
            body={briefing.hazardsAndTiming}
            tone="amber"
          />
          <BriefingBlock
            title="What to Watch"
            body={briefing.whatToWatch}
            tone="sage"
          />
        </div>
      )}

      {/* Follow-up Q&A */}
      <div className="mt-4 border-t border-border pt-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <MessageSquare className="h-3.5 w-3.5 text-muted" />
          <span className="text-[11px] font-medium text-muted">
            Ask about this data:
          </span>
          {chips.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={qaLoading || !hasAnyData}
              onClick={() => void handleAsk(chip)}
              className="cursor-pointer rounded-full border border-border bg-surface-calm px-3 py-1 text-[11px] text-text-secondary transition hover:border-accent/40 hover:bg-accent-soft hover:text-accent-bright disabled:opacity-50"
            >
              {chip}
            </button>
          ))}
        </div>

        {history.length > 0 && (
          <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
            {history.map((turn, idx) => (
              <div
                key={idx}
                className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  turn.role === "user"
                    ? "ml-8 bg-accent text-on-accent font-medium"
                    : "mr-8 whitespace-pre-line border border-border bg-surface-calm text-text-secondary"
                }`}
              >
                <span className="mr-1.5 text-[10px] font-semibold uppercase tracking-wider opacity-75">
                  {turn.role === "user" ? "You:" : "AI Met:"}
                </span>
                {turn.text}
              </div>
            ))}
            {qaLoading && (
              <div className="flex items-center gap-2 px-3 py-1 text-xs text-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-bright" />
                Analyzing live meteorological data…
              </div>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAsk(question);
          }}
          className="mt-3 flex gap-2"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={500}
            disabled={qaLoading || !hasAnyData}
            placeholder="Ask a follow-up (e.g., Will winds stay gusty tonight?)"
            className="min-w-0 flex-1 rounded-full border border-border-strong bg-surface-calm px-4 py-2 text-xs text-text placeholder:text-muted focus:border-accent focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={qaLoading || !question.trim() || !hasAnyData}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-surface-elevated px-4 py-2 text-xs font-medium text-text transition hover:bg-surface-hover disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            Ask
          </button>
        </form>
      </div>
    </section>
  );
}

function BriefingBlock({
  title,
  body,
  tone,
}: {
  readonly title: string;
  readonly body: string;
  readonly tone: "accent" | "teal" | "amber" | "sage";
}) {
  return (
    <div className="sanctuary-subcard space-y-1.5 p-3.5">
      <Badge tone={tone}>{title}</Badge>
      <p className="text-xs leading-relaxed text-text-secondary">{body}</p>
    </div>
  );
}
