import { createSignal, Show } from "solid-js";
import { BookOpen, ChevronDown, ChevronUp } from "@/components/ui/Icons";
import { Badge } from "@/components/ui/Primitives";
import { Sheet } from "@/components/ui/Sheet";
import type { MeteorologyExplainer } from "@/lib/explainers";

interface ExplainerSheetProps {
  readonly explainer: MeteorologyExplainer | null;
  readonly onClose: () => void;
}

export function ExplainerSheet(props: ExplainerSheetProps) {
  const [showRef, setShowRef] = createSignal(false);

  return (
    <Sheet
      open={Boolean(props.explainer)}
      onClose={() => {
        setShowRef(false);
        props.onClose();
      }}
      title={props.explainer?.title ?? "Meteorology Context"}
      subtitle={props.explainer?.category}
    >
      <Show when={props.explainer}>
        {(exp) => (
          <div class="space-y-4">
            <Show when={exp().currentReading}>
              {(reading) => (
                <div class="sanctuary-subcard flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <span class="text-[11px] font-medium uppercase tracking-wider text-muted">
                    Current signal
                  </span>
                  <Badge tone={exp().tone} class="num">
                    {reading()}
                  </Badge>
                </div>
              )}
            </Show>

            <SectionBlock heading="What it is" body={exp().whatItIs} />
            <SectionBlock heading="How today reads" body={exp().howTodayReads} />
            <SectionBlock heading="Why it matters" body={exp().whyItMatters} />

            <div class="border-t border-border pt-3">
              <button
                type="button"
                onClick={() => setShowRef((v) => !v)}
                class="flex w-full cursor-pointer items-center justify-between text-xs font-medium text-muted transition hover:text-text"
              >
                <span class="inline-flex items-center gap-1.5">
                  <BookOpen class="h-3.5 w-3.5 text-accent-bright" />
                  Meteorological reference
                </span>
                <Show when={showRef()} fallback={<ChevronDown class="h-3.5 w-3.5" />}>
                  <ChevronUp class="h-3.5 w-3.5" />
                </Show>
              </button>
              <Show when={showRef()}>
                <p class="mt-2 rounded-xl border border-border bg-surface-calm px-3.5 py-2.5 text-xs leading-relaxed text-text-secondary">
                  {exp().reference}
                </p>
              </Show>
            </div>
          </div>
        )}
      </Show>
    </Sheet>
  );
}

function SectionBlock(props: { readonly heading: string; readonly body: string }) {
  return (
    <div class="space-y-1">
      <h3 class="text-[11px] font-semibold uppercase tracking-wider text-muted">
        {props.heading}
      </h3>
      <p class="text-sm leading-relaxed text-text-secondary">{props.body}</p>
    </div>
  );
}
