import { createSignal, For, Show } from "solid-js";
import { AlertTriangle, ChevronDown, ChevronUp, ShieldAlert } from "@/components/ui/Icons";
import { formatClockTime } from "@/lib/types/dashboard";
import type { ActiveAlert } from "@/providers/nws/client";

interface AlertBannerProps {
  readonly alerts: readonly ActiveAlert[];
  readonly degradedSources: readonly string[];
}

function severityStyle(severity: string): string {
  const s = severity.toLowerCase();
  if (s === "extreme" || s === "severe") {
    return "border-rose/35 bg-rose-soft text-rose-bright";
  }
  if (s === "moderate") {
    return "border-amber/35 bg-amber-soft text-amber-bright";
  }
  return "border-accent/30 bg-accent-soft text-accent-bright";
}

export function AlertBanner(props: AlertBannerProps) {
  const [expandedId, setExpandedId] = createSignal<string | null>(null);

  return (
    <Show when={props.alerts.length > 0 || props.degradedSources.length > 0}>
      <div class="space-y-2">
        <For each={props.alerts}>
          {(alert) => {
            const isOpen = () => expandedId() === alert.id;
            return (
              <div class={`rounded-2xl border px-4 py-3 ${severityStyle(alert.severity)}`}>
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen() ? null : alert.id)}
                  class="flex w-full cursor-pointer items-center justify-between gap-3 text-left"
                >
                  <div class="flex flex-wrap items-center gap-2">
                    <ShieldAlert class="h-4 w-4 shrink-0" />
                    <span class="font-display text-sm font-semibold">{alert.event}</span>
                    <Show when={alert.expires}>
                      {(exp) => (
                        <span class="num text-xs opacity-80">until {formatClockTime(exp())}</span>
                      )}
                    </Show>
                  </div>
                  <Show when={isOpen()} fallback={<ChevronDown class="h-4 w-4 shrink-0" />}>
                    <ChevronUp class="h-4 w-4 shrink-0" />
                  </Show>
                </button>
                <Show when={isOpen()}>
                  <div class="mt-3 space-y-2 border-t border-border pt-3 text-xs leading-relaxed text-text-secondary">
                    <Show when={alert.headline}>
                      <p class="font-semibold text-text">{alert.headline}</p>
                    </Show>
                    <Show when={alert.description}>
                      <p class="whitespace-pre-line">{alert.description}</p>
                    </Show>
                    <Show when={alert.instruction}>
                      <p class="font-medium text-text">Action: {alert.instruction}</p>
                    </Show>
                  </div>
                </Show>
              </div>
            );
          }}
        </For>

        <Show when={props.degradedSources.length > 0}>
          <div class="flex flex-wrap items-center gap-2 rounded-2xl border border-amber/30 bg-amber-soft px-3.5 py-2 text-xs text-amber-bright">
            <AlertTriangle class="h-3.5 w-3.5 shrink-0" />
            <span class="font-semibold">Partial upstream data:</span>
            <span class="opacity-90">{props.degradedSources.join(" · ")}</span>
          </div>
        </Show>
      </div>
    </Show>
  );
}
