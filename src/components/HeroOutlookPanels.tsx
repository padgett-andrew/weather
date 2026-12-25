import { Show } from "solid-js";
import { HelpCircle } from "@/components/ui/Icons";
import type { SemanticTone } from "@/lib/types/weather";
import { HERO_RING_STROKE } from "./hero-helpers";

export function PrecipAgreementPanel(props: {
  readonly agreementPct: number | null;
  readonly decisionTone: SemanticTone;
  readonly headline: string;
  readonly detail: string;
  readonly onExplainPop: () => void;
}) {
  const r = 42;
  const circ = 2 * Math.PI * r;
  const dashOffset = () => {
    const pct = props.agreementPct ?? 0;
    return circ * (1 - Math.max(0, Math.min(100, pct)) / 100);
  };
  const precipVisibleLabel = () =>
    props.agreementPct !== null ? `${props.agreementPct}% 24h precip` : "— 24h precip";

  return (
    <div class="tonal-panel flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5 lg:col-span-7">
      <button
        type="button"
        onClick={() => props.onExplainPop()}
        class="group relative flex h-24 w-24 shrink-0 cursor-pointer items-center justify-center self-start rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:self-center"
        aria-label={`${precipVisibleLabel()} — explain precipitation agreement`}
      >
        <svg viewBox="0 0 100 100" aria-hidden="true" class="h-24 w-24 -rotate-90">
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke="var(--pd-color-border-strong)"
            stroke-width="7"
          />
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke={HERO_RING_STROKE[props.decisionTone]}
            stroke-width="7"
            stroke-linecap="round"
            stroke-dasharray={String(circ)}
            stroke-dashoffset={String(dashOffset())}
            class="transition-all duration-500 motion-reduce:transition-none"
          />
        </svg>
        <div class="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span class="num font-display text-xl font-semibold text-text">
            {props.agreementPct !== null ? `${props.agreementPct}%` : "—"}
          </span>
          <span class="text-[11px] font-medium text-muted">24h precip</span>
        </div>
        <span
          aria-hidden="true"
          class="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-surface-elevated text-muted shadow-xs transition group-hover:text-accent-bright"
        >
          <HelpCircle class="h-3 w-3" />
        </span>
      </button>

      <div class="min-w-0 flex-1 space-y-1">
        <h2 class="font-display text-lg font-semibold leading-snug tracking-tight text-text">
          {props.headline}
        </h2>
        <Show when={props.detail}>
          {(detail) => <p class="text-xs leading-relaxed text-text-secondary">{detail()}</p>}
        </Show>
      </div>
    </div>
  );
}

export function CalmForecasterPanel(props: {
  readonly take: string;
  readonly agreementPct: number | null;
  readonly departureNote: string | null;
  readonly onExplainPop: () => void;
}) {
  const precipLabel = () =>
    props.agreementPct !== null ? `${props.agreementPct}% 24h precip` : "0% 24h precip";
  return (
    <div class="tonal-panel flex flex-col justify-between gap-3 p-5 lg:col-span-7">
      <p class="font-display text-lg font-medium leading-snug tracking-tight text-text sm:text-xl">
        {props.take}
      </p>
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <Show when={props.departureNote}>
          {(note) => <span class="num text-text-secondary">{note()}</span>}
        </Show>
        <button
          type="button"
          onClick={() => props.onExplainPop()}
          aria-label={`${precipLabel()} — explain precipitation agreement`}
          class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-surface-calm px-3 py-1.5 text-xs font-medium text-text-secondary transition hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[32px]"
        >
          <span class="num font-semibold text-sage-bright">
            {props.agreementPct !== null ? `${props.agreementPct}%` : "0%"}
          </span>
          <span>24h precip</span>
          <HelpCircle class="h-3.5 w-3.5 text-muted" />
        </button>
      </div>
    </div>
  );
}
