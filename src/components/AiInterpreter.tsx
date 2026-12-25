import { createEffect, createSignal, createUniqueId, For, Show } from "solid-js";
import { AlertCircle, Loader2, Send, Sparkles } from "@/components/ui/Icons";
import {
  type AiLocationTarget,
  createAiInterpreterController,
  type QaTurn,
} from "@/lib/ai-interpreter-controller";
import type { LocationConfig } from "@/lib/config/locations";
import type {
  AfdApiResponse,
  EnsembleApiResponse,
  ModelsApiResponse,
  ObservationsApiResponse,
} from "@/lib/types/dashboard";
import type { AiBriefing } from "@/lib/types/weather";
import { MAX_QA_QUESTION_CHARS } from "@/services/domain/ai-context";

interface AiInterpreterProps {
  readonly location: LocationConfig;
  readonly observations: ObservationsApiResponse | null;
  readonly ensemble: EnsembleApiResponse | null;
  readonly models: ModelsApiResponse | null;
  readonly afd: AfdApiResponse | null;
  readonly dataLoading: boolean;
  readonly active?: boolean;
}

const DEFAULT_PROMPTS = [
  "How confident is this forecast?",
  "Any hazards to watch for?",
  "Where do the models disagree?",
];

export function AiInterpreter(props: AiInterpreterProps) {
  const inputId = createUniqueId();
  const [briefing, setBriefing] = createSignal<AiBriefing | null>(null);
  const [briefingLoading, setBriefingLoading] = createSignal(false);
  const [qaLoading, setQaLoading] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [question, setQuestion] = createSignal("");
  const [history, setHistory] = createSignal<QaTurn[]>([]);
  let autoRequestedForLocation: string | null = null;

  const controller = createAiInterpreterController({
    setBriefing,
    setBriefingLoading,
    setQaLoading,
    setError,
    setQuestion,
    setHistory,
  });

  createEffect(
    () => props.location.id,
    () => {
      controller.resetForLocation();
      autoRequestedForLocation = null;
    }
  );

  createEffect(
    () => true,
    () => () => controller.abortAll()
  );

  const hasAnyData = () =>
    Boolean(props.observations || props.ensemble || props.models || props.afd);

  function getLocationTarget(): AiLocationTarget {
    return {
      lat: props.location.lat,
      lon: props.location.lon,
      office: props.location.nwsOffice || undefined,
      timezone: props.location.timezone,
      stations: props.location.stations.map((s) => s.id).slice(0, 4),
    };
  }

  // Auto-load the 15-minute edge-cached briefing once when Discussion tab is active
  createEffect(
    () => ({
      active: Boolean(props.active),
      ready: hasAnyData() && !props.dataLoading,
      locId: props.location.id,
    }),
    ({ active, ready, locId }) => {
      if (!active || !ready || briefing() || briefingLoading()) return;
      if (autoRequestedForLocation === locId) return;
      autoRequestedForLocation = locId;
      void controller.generateBriefing(getLocationTarget());
    }
  );

  async function handleGenerateBriefing() {
    autoRequestedForLocation = props.location.id;
    await controller.generateBriefing(getLocationTarget());
  }

  async function handleAsk(promptText: string) {
    if (!promptText.trim() || qaLoading()) return;
    await controller.askQuestion(promptText, getLocationTarget(), history());
  }

  const chips = () => {
    const b = briefing();
    return b && b.suggestedQuestions.length > 0 ? b.suggestedQuestions : DEFAULT_PROMPTS;
  };

  return (
    <section class="border-t border-border/60 pt-7 sm:pt-8">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2">
          <Sparkles class="h-4 w-4 shrink-0 text-violet-bright" />
          <h2 class="font-display text-lg font-semibold tracking-tight text-text">
            Forecast Q&amp;A
          </h2>
        </div>

        <button
          type="button"
          onClick={() => void handleGenerateBriefing()}
          disabled={briefingLoading() || props.dataLoading || !hasAnyData()}
          class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-accent-solid px-4 py-2 text-xs font-semibold text-on-accent-solid shadow-xs transition hover:bg-accent-solid-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50 sm:min-h-[36px]"
        >
          <Show
            when={briefingLoading()}
            fallback={
              <>
                <Sparkles class="h-3.5 w-3.5" />
                {briefing() ? "Refresh" : "Briefing"}
              </>
            }
          >
            <Loader2 class="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
            Summarizing…
          </Show>
        </button>
      </div>

      <Show when={error()}>
        {(err) => (
          <div
            role="status"
            aria-live="polite"
            class="mt-3.5 flex items-center gap-2 rounded-2xl bg-rose-soft px-3.5 py-2.5 text-xs text-rose-bright"
          >
            <AlertCircle class="h-4 w-4 shrink-0" />
            <span>{err()}</span>
          </div>
        )}
      </Show>

      <Show when={briefing()}>
        {(b) => (
          <div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            <BriefingBlock title="Bottom line" body={b().bottomLine} tone="accent" />
            <BriefingBlock title="Confidence" body={b().confidenceAndSpread} tone="teal" />
            <BriefingBlock title="Hazards" body={b().hazardsAndTiming} tone="amber" />
            <BriefingBlock title="What to watch" body={b().whatToWatch} tone="sage" />
          </div>
        )}
      </Show>

      <div class="mt-5 space-y-3">
        <div class="scroll-strip flex items-center gap-2">
          <For each={chips()}>
            {(chip) => (
              <button
                type="button"
                disabled={qaLoading() || !hasAnyData()}
                onClick={() => void handleAsk(chip)}
                class="min-h-[44px] shrink-0 cursor-pointer rounded-full bg-surface-calm px-3.5 py-1.5 text-xs text-text-secondary transition hover:bg-accent-soft hover:text-accent-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50 sm:min-h-[34px]"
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
                  class={[
                    "rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed",
                    turn.role === "user"
                      ? "ml-8 bg-accent-solid font-medium text-on-accent-solid"
                      : "mr-8 whitespace-pre-line bg-surface-calm text-text-secondary",
                  ]}
                >
                  {turn.text}
                </div>
              )}
            </For>
            <Show when={qaLoading()}>
              <div class="flex items-center gap-2 px-3 py-1 text-xs text-muted">
                <Loader2 class="h-3.5 w-3.5 animate-spin motion-reduce:animate-none text-accent-bright" />
                Thinking…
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
          <label for={inputId} class="sr-only">
            Ask about this forecast
          </label>
          <input
            id={inputId}
            type="text"
            value={question()}
            onInput={(e) => setQuestion(e.currentTarget.value)}
            maxlength={MAX_QA_QUESTION_CHARS}
            disabled={qaLoading() || !hasAnyData()}
            aria-label="Ask about this forecast"
            placeholder="Ask about this forecast…"
            class="min-h-[44px] min-w-0 flex-1 rounded-full bg-surface-calm px-4 py-2 text-base text-text placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-50 sm:text-sm"
          />
          <button
            type="submit"
            disabled={qaLoading() || !question().trim() || !hasAnyData()}
            class="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-surface-elevated px-4 py-2 text-xs font-semibold text-text transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50"
          >
            <Send class="h-3.5 w-3.5" />
            Ask
          </button>
        </form>
      </div>
    </section>
  );
}

const BRIEFING_HEADING_TONE: Record<"accent" | "teal" | "amber" | "sage", string> = {
  accent: "text-accent-bright",
  teal: "text-teal-bright",
  amber: "text-amber-bright",
  sage: "text-sage-bright",
};

function BriefingBlock(props: {
  readonly title: string;
  readonly body: string;
  readonly tone: "accent" | "teal" | "amber" | "sage";
}) {
  return (
    <div class="tonal-tile space-y-1 p-3.5">
      <div class={`text-xs font-medium ${BRIEFING_HEADING_TONE[props.tone]}`}>{props.title}</div>
      <p class="text-xs leading-relaxed text-text-secondary">{props.body}</p>
    </div>
  );
}
