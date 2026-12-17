import { Show } from "solid-js";
import { Badge } from "@/components/ui/Primitives";
import { Sheet } from "@/components/ui/Sheet";
import type { MeteorologyExplainer } from "@/lib/explainers";

interface ExplainerSheetProps {
  readonly explainer: MeteorologyExplainer | null;
  readonly onClose: () => void;
}

export function ExplainerSheet(props: ExplainerSheetProps) {
  return (
    <Sheet
      open={Boolean(props.explainer)}
      onClose={props.onClose}
      title={props.explainer?.title ?? "Forecast Context"}
      subtitle={props.explainer?.category}
    >
      <Show when={props.explainer}>
        {(exp) => (
          <div class="space-y-4">
            <Show when={exp().currentReading}>
              {(reading) => (
                <div class="tonal-tile flex flex-wrap items-center justify-between gap-2 px-4 py-3">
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
