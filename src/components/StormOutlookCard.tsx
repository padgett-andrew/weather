import { Show } from "solid-js";
import { GitCompare, Radar, Snowflake } from "@/components/ui/Icons";
import type { UpcomingStormBriefing } from "@/lib/types/weather";

interface StormOutlookCardProps {
  readonly briefing: UpcomingStormBriefing | null;
  readonly onOpenSnowBands: () => void;
  readonly onOpenModels: () => void;
}

function formatSnowInches(v: number | null): string {
  if (v === null) return "—";
  if (v < 0.05) return '0"';
  if (Math.abs(v - Math.round(v)) < 0.05) return `${Math.round(v)}"`;
  return `${v.toFixed(1)}"`;
}

function toneIconContainerClass(tone: UpcomingStormBriefing["tone"]): string {
  if (tone === "warning") return "bg-rose-soft text-rose-bright";
  if (tone === "watch") return "bg-amber-soft text-amber-bright";
  return "bg-teal-soft text-teal-bright";
}

export function StormOutlookCard(props: StormOutlookCardProps) {
  return (
    <Show when={props.briefing}>
      {(b) => {
        const expectedSnow = () => b().nwsOfficialSnowIn ?? b().snowP50In;
        const expectedSource = () => (b().nwsOfficialSnowIn !== null ? "NWS" : "Median");
        const lowEndSnow = () => {
          const p10 = b().snowP10In;
          const exp = expectedSnow();
          if (p10 === null) return null;
          return exp !== null ? Math.min(p10, exp) : p10;
        };
        const highEndSnow = () => {
          const p90 = b().snowP90In;
          const exp = expectedSnow();
          if (p90 === null) return null;
          return exp !== null ? Math.max(p90, exp) : p90;
        };
        const hasSnowRange = () =>
          Math.max(
            b().snowP10In ?? 0,
            b().snowP50In ?? 0,
            b().snowP90In ?? 0,
            b().nwsOfficialSnowIn ?? 0
          ) >= 0.1;

        return (
          <section aria-label="Storm outlook" class="tonal-panel space-y-4 p-4 sm:p-5">
            <div class="flex items-start gap-3">
              <div
                class={[
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                  toneIconContainerClass(b().tone),
                ]}
              >
                <Snowflake class="h-4 w-4" />
              </div>
              <div class="min-w-0 flex-1">
                <h2 class="font-display text-base font-semibold tracking-tight text-text sm:text-lg">
                  {b().headline}
                </h2>
                <p class="mt-0.5 text-xs leading-relaxed text-text-secondary">
                  {b().timingSummary}
                </p>
              </div>
            </div>

            <div class="space-y-2 border-t border-border/50 pt-3">
              <Show
                when={hasSnowRange()}
                fallback={<p class="num text-sm font-semibold text-text">{b().snowRangeText}</p>}
              >
                <div class="grid grid-cols-3 divide-x divide-border/50">
                  <div class="pr-3">
                    <div class="text-[11px] font-medium text-muted">Low-end</div>
                    <div class="num mt-0.5 text-base font-semibold text-text sm:text-lg">
                      {formatSnowInches(lowEndSnow())}
                    </div>
                  </div>
                  <div class="px-3">
                    <div class="flex items-baseline justify-between gap-1">
                      <span class="text-[11px] font-medium text-muted">Expected</span>
                      <span class="text-[11px] text-muted">{expectedSource()}</span>
                    </div>
                    <div class="num mt-0.5 text-base font-semibold text-teal-bright sm:text-lg">
                      {formatSnowInches(expectedSnow())}
                    </div>
                  </div>
                  <div class="pl-3">
                    <div class="text-[11px] font-medium text-muted">High-end</div>
                    <div class="num mt-0.5 text-base font-semibold text-amber-bright sm:text-lg">
                      {formatSnowInches(highEndSnow())}
                    </div>
                  </div>
                </div>
              </Show>

              <Show when={b().exceedanceText}>
                {(ex) => <p class="num text-xs text-muted">{ex()}</p>}
              </Show>
            </div>

            <div class="space-y-2 border-t border-border/50 pt-3 text-xs leading-relaxed text-text-secondary">
              <p>
                <span class="font-semibold text-text">Why totals may shift: </span>
                {b().uncertaintyText}
              </p>
              <Show when={b().impactsText}>
                {(impacts) => (
                  <p>
                    <span class="font-semibold text-text">What to plan for: </span>
                    {impacts()}
                  </p>
                )}
              </Show>
            </div>

            <div class="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => props.onOpenSnowBands()}
                class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl bg-accent-soft px-3.5 py-2 text-xs font-medium text-accent-bright transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[36px]"
              >
                <Radar class="h-3.5 w-3.5 shrink-0" />
                {hasSnowRange() ? "View snow bands" : "View storm bands"}
              </button>
              <button
                type="button"
                onClick={() => props.onOpenModels()}
                class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl bg-surface-elevated px-3.5 py-2 text-xs font-medium text-text transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[36px]"
              >
                <GitCompare class="h-3.5 w-3.5 shrink-0" />
                Compare models
              </button>
            </div>
          </section>
        );
      }}
    </Show>
  );
}
