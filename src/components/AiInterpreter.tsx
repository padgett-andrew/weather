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
  "What are the biggest travel or commute hazards?",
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
    <section className="rounded-xl border border-indigo-500/30 bg-gradient-to-br from-slate-900/95 via-slate-900/85 to-indigo-950/35 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-indigo-300">
                AI Meteorologist Briefing &amp; Q&amp;A
              </h2>
              {modelUsed && (
                <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
                  {modelUsed}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Synthesizes live METARs, 120+ ensemble members, thermal profile,
              SPC/LSRs, and NWS MPX AFD into plain English
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleGenerateBriefing()}
          disabled={briefingLoading || dataLoading || !hasAnyData}
          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/40 bg-indigo-500/20 px-3.5 py-1.5 text-xs font-medium text-indigo-200 transition-colors hover:bg-indigo-500/30 disabled:opacity-50"
        >
          {briefingLoading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Interpreting...
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              {briefing ? "Regenerate Briefing" : "Generate AI Briefing"}
            </>
          )}
        </button>
      </div>

      {error && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {briefing && (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <BriefingBlock
            title="Bottom Line"
            body={briefing.bottomLine}
            accent="border-indigo-500/30 bg-indigo-950/25"
          />
          <BriefingBlock
            title="Confidence & Boom/Bust"
            body={briefing.confidenceAndSpread}
            accent="border-cyan-500/25 bg-slate-950/50"
          />
          <BriefingBlock
            title="Hazards & Timing"
            body={briefing.hazardsAndTiming}
            accent="border-amber-500/25 bg-slate-950/50"
          />
          <BriefingBlock
            title="What to Watch"
            body={briefing.whatToWatch}
            accent="border-emerald-500/25 bg-slate-950/50"
          />
        </div>
      )}

      {/* Follow-up Q&A */}
      <div className="mt-4 border-t border-slate-800/80 pt-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <MessageSquare className="h-3.5 w-3.5 text-slate-400" />
          <span className="text-[11px] font-medium text-slate-400">
            Ask about this data:
          </span>
          {chips.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={qaLoading || !hasAnyData}
              onClick={() => void handleAsk(chip)}
              className="rounded-full border border-slate-700/80 bg-slate-950/60 px-2.5 py-1 text-[11px] text-slate-300 transition-colors hover:border-indigo-400/40 hover:text-indigo-200 disabled:opacity-50"
            >
              {chip}
            </button>
          ))}
        </div>

        {history.length > 0 && (
          <div className="mt-3 max-h-60 space-y-2 overflow-y-auto pr-1">
            {history.map((turn, idx) => (
              <div
                key={idx}
                className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${
                  turn.role === "user"
                    ? "ml-6 border border-indigo-500/25 bg-indigo-950/40 text-indigo-100"
                    : "mr-6 whitespace-pre-line border border-slate-800 bg-slate-950/70 text-slate-200"
                }`}
              >
                <span className="mr-1.5 font-mono text-[10px] uppercase text-slate-400">
                  {turn.role === "user" ? "You:" : "AI Met:"}
                </span>
                {turn.text}
              </div>
            ))}
            {qaLoading && (
              <div className="flex items-center gap-2 px-3 py-1 text-xs text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Analyzing live data...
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
            placeholder="Ask a follow-up (e.g., Will winds stay gusty through tonight?)"
            className="flex-1 rounded-lg border border-slate-700/80 bg-slate-950/70 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-400 focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={qaLoading || !question.trim() || !hasAnyData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 disabled:opacity-50"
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
  accent,
}: {
  title: string;
  body: string;
  accent: string;
}) {
  return (
    <div className={`rounded-lg border p-3.5 ${accent}`}>
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
        {title}
      </h3>
      <p className="mt-1.5 text-xs leading-relaxed text-slate-200">{body}</p>
    </div>
  );
}
