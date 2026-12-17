import { For, Show } from "solid-js";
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
    >
      <Show when={props.explainer}>
        {(exp) => (
          <div class="space-y-4">
            <Show when={exp().currentReading}>
              {(reading) => (
                <div class="tonal-tile num px-4 py-3 text-sm font-medium text-text">
                  {reading()}
                </div>
              )}
            </Show>

            <For each={exp().sections}>
              {(section) => <SectionBlock heading={section.heading} body={section.body} />}
            </For>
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
