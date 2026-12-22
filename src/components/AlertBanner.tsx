import { createMemo, createSignal, For, Show } from "solid-js";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  ShieldAlert,
} from "@/components/ui/Icons";
import { formatClockTime } from "@/lib/types/dashboard";
import type { ActiveAlert } from "@/lib/types/weather";

interface AlertBannerProps {
  readonly alerts: readonly ActiveAlert[];
  readonly degradedAreas: readonly string[];
  readonly minorNotes?: readonly string[];
  readonly statusNotice?: string | null;
  readonly timeZone?: string;
  readonly onRetry?: () => void;
  readonly onViewRadar?: () => void;
}

const SEVERITY_RANK: Readonly<Record<string, number>> = {
  extreme: 0,
  severe: 1,
  moderate: 2,
  minor: 3,
  unknown: 4,
};

function isHighSeverityAlert(severity: string): boolean {
  const s = severity.toLowerCase();
  return s === "extreme" || s === "severe";
}

function shouldAutoExpandAlert(alert: ActiveAlert): boolean {
  return alert.severity.toLowerCase() === "extreme" && !/winter storm/i.test(alert.event);
}

export function sortAlertsBySeverity(alerts: readonly ActiveAlert[]): ActiveAlert[] {
  return [...alerts].sort((a, b) => {
    const ra = SEVERITY_RANK[a.severity.toLowerCase()] ?? 4;
    const rb = SEVERITY_RANK[b.severity.toLowerCase()] ?? 4;
    return ra - rb;
  });
}

function severityStyle(severity: string): string {
  const s = severity.toLowerCase();
  if (s === "extreme" || s === "severe") {
    return "bg-rose-soft text-rose-bright";
  }
  if (s === "moderate") {
    return "bg-amber-soft text-amber-bright";
  }
  return "bg-accent-soft text-accent-bright";
}

export function AlertBanner(props: AlertBannerProps) {
  const [toggledIds, setToggledIds] = createSignal<ReadonlySet<string>>(new Set());

  const sortedAlerts = createMemo(() => sortAlertsBySeverity(props.alerts));
  const minorNotes = () => props.minorNotes ?? [];
  const hasVisibleContent = () =>
    sortedAlerts().length > 0 ||
    props.degradedAreas.length > 0 ||
    minorNotes().length > 0 ||
    Boolean(props.statusNotice);

  const toggleAlert = (id: string) => {
    setToggledIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Show when={hasVisibleContent()}>
      <div class="space-y-2">
        <For each={sortedAlerts()}>
          {(alert) => {
            const highSeverity = () => isHighSeverityAlert(alert.severity);
            const autoExpand = () => shouldAutoExpandAlert(alert);
            const isOpen = () =>
              autoExpand() ? !toggledIds().has(alert.id) : toggledIds().has(alert.id);
            return (
              <div
                role={highSeverity() ? "alert" : "region"}
                aria-live={highSeverity() ? "assertive" : undefined}
                aria-label={highSeverity() ? undefined : alert.event}
                class={["rounded-2xl px-4 py-2.5", severityStyle(alert.severity)]}
              >
                <button
                  type="button"
                  aria-expanded={isOpen() ? "true" : "false"}
                  onClick={() => toggleAlert(alert.id)}
                  class="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[32px]"
                >
                  <div class="flex flex-wrap items-center gap-2">
                    <ShieldAlert class="h-4 w-4 shrink-0" />
                    <span class="font-display text-sm font-semibold">{alert.event}</span>
                    <Show when={alert.expires}>
                      {(exp) => (
                        <span class="num text-xs opacity-80">
                          until {formatClockTime(exp(), props.timeZone)}
                        </span>
                      )}
                    </Show>
                  </div>
                  <Show when={isOpen()} fallback={<ChevronDown class="h-4 w-4 shrink-0" />}>
                    <ChevronUp class="h-4 w-4 shrink-0" />
                  </Show>
                </button>
                <Show when={autoExpand() && !isOpen() && alert.headline}>
                  {(headline) => (
                    <p class="mt-1 text-xs font-medium text-text-secondary">{headline()}</p>
                  )}
                </Show>
                <Show when={isOpen()}>
                  <div class="mt-3 space-y-2 border-t border-border pt-3 text-xs leading-relaxed text-text-secondary">
                    <Show when={alert.headline}>
                      <p class="font-semibold text-text">{alert.headline}</p>
                    </Show>
                    <Show when={alert.instruction}>
                      <p class="font-medium text-text">{alert.instruction}</p>
                    </Show>
                    <Show when={alert.description}>
                      <p class="whitespace-pre-line">{alert.description}</p>
                    </Show>
                    <Show when={highSeverity() && Boolean(alert.geometry) && props.onViewRadar}>
                      <div class="pt-1">
                        <button
                          type="button"
                          onClick={() => props.onViewRadar?.()}
                          class="inline-flex min-h-[44px] cursor-pointer items-center rounded-full bg-surface/80 px-3.5 py-1.5 text-xs font-medium text-text transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[32px]"
                        >
                          View on Radar
                        </button>
                      </div>
                    </Show>
                  </div>
                </Show>
              </div>
            );
          }}
        </For>

        <Show when={props.statusNotice}>
          {(notice) => (
            <div
              role="status"
              aria-live="polite"
              class="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-calm px-3.5 py-2 text-xs text-text-secondary"
            >
              <span>{notice()}</span>
              <Show when={props.onRetry}>
                <button
                  type="button"
                  onClick={() => props.onRetry?.()}
                  class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-surface-elevated px-3 py-1 text-xs font-medium text-text transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[30px]"
                >
                  <RotateCcw class="h-3 w-3" />
                  Retry
                </button>
              </Show>
            </div>
          )}
        </Show>

        <Show when={props.degradedAreas.length > 0}>
          <div
            role="status"
            aria-live="polite"
            class="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-soft px-3.5 py-2 text-xs text-amber-bright"
          >
            <div class="flex items-center gap-2">
              <AlertTriangle class="h-3.5 w-3.5 shrink-0" />
              <span>{props.degradedAreas.join(", ")} temporarily unavailable.</span>
            </div>
            <Show when={props.onRetry}>
              <button
                type="button"
                onClick={() => props.onRetry?.()}
                class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-surface/75 px-3 py-1 text-xs font-medium text-text transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[30px]"
              >
                <RotateCcw class="h-3 w-3" />
                Retry
              </button>
            </Show>
          </div>
        </Show>

        <Show when={props.degradedAreas.length === 0 && minorNotes().length > 0}>
          <div
            role="status"
            aria-live="polite"
            class="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-calm px-3.5 py-2 text-xs text-muted"
          >
            <span>{minorNotes().join(" · ")}.</span>
            <Show when={props.onRetry}>
              <button
                type="button"
                onClick={() => props.onRetry?.()}
                class="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-surface-elevated px-3 py-1 text-xs font-medium text-text-secondary transition hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[30px]"
              >
                <RotateCcw class="h-3 w-3" />
                Retry
              </button>
            </Show>
          </div>
        </Show>
      </div>
    </Show>
  );
}
