import { createEffect, createSignal, For, Show } from "solid-js";
import { AlertCircle, Loader2, MessageSquare, Send, Sparkles } from "@/components/ui/Icons";
import { Badge } from "@/components/ui/Primitives";
import type { LocationConfig } from "@/lib/config/locations";
import type {
  AfdApiResponse,
  ClimateApiResponse,
  ConvectiveApiResponse,
  EnsembleApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";
import { buildMeteorologicalSnapshot, type AiBriefing } from "@/services/ai-context";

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

export function AiInterpreter(props: AiInterpreterProps) {
  const [briefing, setBriefing] = createSignal<AiBriefing | null>(null);
  const [modelUsed, setModelUsed] = createSignal<string | null>(null);
  const [briefingLoading, setBriefingLoading] = createSignal(false);
  const [qaLoading, setQaLoading] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [question, setQuestion] = createSignal("");
  const [history, setHistory] = createSignal<QaTurn[]>([]);

  createEffect(
    () => props.location.id,
    () => {
      setBriefing(null);
      setHistory([]);
      setError(null);
    }
  );

  const hasAnyData = () =>
    Boolean(props.observations || props.ensemble || props.models || props.afd);

  function getSnapshotText(): string {
    return buildMeteorologicalSnapshot({
      location: props.location,
      observations: props.observations,
      ensemble: props.ensemble,
      models: props.models,
      afd: props.afd,
      convective: props.convective,
      climate: props.climate,
      degradedSources: props.degradedSources,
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
        err instanceof Error ? err.message : "Network error while contacting AI interpreter."
      );
    } finally {
      setBriefingLoading(false);
    }
  }

  async function handleAsk(promptText: string) {
    const trimmed = promptText.trim();
    if (!trimmed || qaLoading()) return;

    const prevHistory = history();
    const nextHistory: QaTurn[] = [...prevHistory, { role: "user", text: trimmed }];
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
          history: prevHistory.slice(-4),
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
        setHistory([...nextHistory, { role: "assistant", text: data.answer }]);
        if (data.model) setModelUsed(data.model);
      }
    } catch {
      setError("Network error while asking follow-up question.");
    } finally {
      setQaLoading(false);
    }
  }

  const chips = () => {
    const b = briefing();
    return b && b.suggestedQuestions.length > 0 ? b.suggestedQuestions : DEFAULT_PROMPTS;
  };

  return (
    <section class="border-t border-border/60 pt-7 sm:pt-8">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-soft text-violet-bright">
            <Sparkles class="h-4 w-4" />
          </div>
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-display text-lg font-semibold tracking-tight text-text">
                AI Meteorologist Briefing &amp; Q&amp;A
              </h2>
              <Show when={modelUsed()}>{(m) => <Badge tone="violet">{m()}</Badge>}</Show>
            </div>
            <p class="text-xs text-muted">
              On-demand Gemini synthesis across live METARs, 100+ ensemble members, thermal profile,
              and NWS {props.location.nwsOffice} AFD
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleGenerateBriefing()}
          disabled={briefingLoading() || props.dataLoading || !hasAnyData()}
          class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent shadow-xs transition hover:bg-accent-bright disabled:opacity-50 sm:min-h-[36px]"
        >
          <Show
            when={briefingLoading()}
            fallback={
              <>
                <Sparkles class="h-3.5 w-3.5" />
                {briefing() ? "Regenerate Briefing" : "Generate AI Deep-Dive"}
              </>
            }
          >
            <Loader2 class="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
            Interpreting…
          </Show>
        </button>
      </div>

      <Show when={error()}>
        {(err) => (
          <div class="mt-3.5 flex items-center gap-2 rounded-2xl bg-rose-soft px-3.5 py-2.5 text-xs text-rose-bright">
            <AlertCircle class="h-4 w-4 shrink-0" />
            <span>{err()}</span>
          </div>
        )}
      </Show>

      <Show when={briefing()}>
        {(b) => (
          <div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            <BriefingBlock title="Bottom Line" body={b().bottomLine} tone="accent" />
            <BriefingBlock
              title="Confidence & Boom/Bust"
              body={b().confidenceAndSpread}
              tone="teal"
            />
            <BriefingBlock title="Hazards & Timing" body={b().hazardsAndTiming} tone="amber" />
            <BriefingBlock title="What to Watch" body={b().whatToWatch} tone="sage" />
          </div>
        )}
      </Show>

      <div class="mt-5 space-y-3">
        <div class="flex items-center gap-1.5 text-xs font-medium text-muted">
          <MessageSquare class="h-3.5 w-3.5" />
          <span>Ask about this data</span>
        </div>

        <div class="scroll-strip flex items-center gap-2">
          <For each={chips()}>
            {(chip) => (
              <button
                type="button"
                disabled={qaLoading() || !hasAnyData()}
                onClick={() => void handleAsk(chip)}
                class="min-h-[44px] shrink-0 cursor-pointer rounded-full bg-surface-calm px-3.5 py-1.5 text-xs text-text-secondary transition hover:bg-accent-soft hover:text-accent-bright disabled:opacity-50 sm:min-h-[34px]"
              >
                {chip}
              </button>
            )}
          </For>
        </div>

        <Show when={history().length > 0}>
          <div class="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
            <For each={history()}>
              {(turn) => (
                <div
                  class={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    turn.role === "user"
                      ? "ml-8 bg-accent font-medium text-on-accent"
                      : "mr-8 whitespace-pre-line bg-surface-calm text-text-secondary"
                  }`}
                >
                  <span class="mr-1.5 text-[10px] font-semibold uppercase tracking-wider opacity-75">
                    {turn.role === "user" ? "You:" : "AI Met:"}
                  </span>
                  {turn.text}
                </div>
              )}
            </For>
            <Show when={qaLoading()}>
              <div class="flex items-center gap-2 px-3 py-1 text-xs text-muted">
                <Loader2 class="h-3.5 w-3.5 animate-spin motion-reduce:animate-none text-accent-bright" />
                Analyzing live meteorological data…
              </div>
            </Show>
          </div>
        </Show>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAsk(question());
          }}
          class="flex gap-2"
        >
          <input
            type="text"
            value={question()}
            onInput={(e) => setQuestion(e.currentTarget.value)}
            maxlength={500}
            disabled={qaLoading() || !hasAnyData()}
            placeholder="Ask a follow-up (e.g., Will winds stay gusty tonight?)"
            class="min-h-[44px] min-w-0 flex-1 rounded-full bg-surface-calm px-4 py-2 text-base text-text placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-50 sm:text-sm"
          />
          <button
            type="submit"
            disabled={qaLoading() || !question().trim() || !hasAnyData()}
            class="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-surface-elevated px-4 py-2 text-xs font-semibold text-text transition hover:bg-surface-hover disabled:opacity-50"
          >
            <Send class="h-3.5 w-3.5" />
            Ask
          </button>
        </form>
      </div>
    </section>
  );
}

function BriefingBlock(props: {
  readonly title: string;
  readonly body: string;
  readonly tone: "accent" | "teal" | "amber" | "sage";
}) {
  return (
    <div class="tonal-tile space-y-1.5 p-3.5">
      <Badge tone={props.tone}>{props.title}</Badge>
      <p class="text-xs leading-relaxed text-text-secondary">{props.body}</p>
    </div>
  );
}
