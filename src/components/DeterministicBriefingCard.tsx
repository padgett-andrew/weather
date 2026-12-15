import { For } from "solid-js";
import { Compass } from "@/components/ui/Icons";
import { Badge } from "@/components/ui/Primitives";
import type { WeatherNuanceSnapshot } from "@/services/nuance-synthesis";

interface DeterministicBriefingCardProps {
  readonly locationLabel: string;
  readonly nuance: WeatherNuanceSnapshot;
}

export function DeterministicBriefingCard(props: DeterministicBriefingCardProps) {
  return (
    <section class="hero-card space-y-4 p-5 sm:p-6">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <Compass class="h-4 w-4 text-accent-bright" />
          <span class="text-xs font-semibold uppercase tracking-wider text-accent-bright">
            Instant Deterministic Synthesis
          </span>
        </div>
        <Badge tone="neutral">{props.locationLabel}</Badge>
      </div>

      <div class="space-y-1">
        <h2 class="font-display text-xl font-semibold tracking-tight text-text sm:text-2xl">
          {props.nuance.decisionHeadline}
        </h2>
        <p class="text-sm leading-relaxed text-text-secondary">{props.nuance.decisionDetail}</p>
      </div>

      <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <For each={props.nuance.bullets}>
          {(b) => (
            <div class="sanctuary-subcard space-y-1.5 p-3.5">
              <Badge tone={b.tone}>{b.title}</Badge>
              <p class="text-xs leading-relaxed text-text-secondary">{b.detail}</p>
            </div>
          )}
        </For>
      </div>
    </section>
  );
}
