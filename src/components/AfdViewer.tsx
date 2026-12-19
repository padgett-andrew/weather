import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { FileText } from "@/components/ui/Icons";
import { InfoHint, Skeleton } from "@/components/ui/Primitives";
import { formatClockTime } from "@/lib/types/dashboard";
import type { ParsedAfd } from "@/lib/types/weather";

interface AfdViewerProps {
  readonly nwsOffice?: string;
  readonly afd: ParsedAfd | null;
  readonly timeZone?: string;
  readonly loading: boolean;
  readonly onExplain?: () => void;
}

type AfdTab = "keyMessages" | "shortTerm" | "discussion" | "longTerm" | "aviation" | "raw";

interface VisibleTab {
  readonly id: AfdTab;
  readonly label: string;
  readonly text: string;
}

export function AfdViewer(props: AfdViewerProps) {
  const [selectedTab, setSelectedTab] = createSignal<AfdTab>("keyMessages");
  const [expanded, setExpanded] = createSignal(false);
  const heading = () => (props.nwsOffice ? `NWS ${props.nwsOffice} Discussion` : "NWS Discussion");

  createEffect(
    () => `${props.nwsOffice ?? ""}:${props.afd?.productId ?? ""}`,
    () => {
      setSelectedTab("keyMessages");
      setExpanded(false);
    }
  );

  const visibleTabs = createMemo<VisibleTab[]>(() => {
    const afd = props.afd;
    if (!afd) return [];
    const tabs: VisibleTab[] = [];
    if (afd.keyMessages?.trim()) {
      tabs.push({ id: "keyMessages", label: "Key Messages", text: afd.keyMessages });
    }
    if (afd.shortTerm?.trim()) {
      tabs.push({ id: "shortTerm", label: "Short Term", text: afd.shortTerm });
    } else if (afd.discussion?.trim()) {
      tabs.push({ id: "discussion", label: "Discussion", text: afd.discussion });
    }
    if (afd.longTerm?.trim()) {
      tabs.push({ id: "longTerm", label: "Long Term", text: afd.longTerm });
    }
    if (afd.aviation?.trim()) {
      tabs.push({ id: "aviation", label: "Aviation", text: afd.aviation });
    }
    if (afd.rawText.trim()) {
      tabs.push({ id: "raw", label: "Full Text", text: afd.rawText });
    }
    return tabs;
  });

  const activeTab = createMemo<VisibleTab | null>(() => {
    const tabs = visibleTabs();
    if (tabs.length === 0) return null;
    return tabs.find((t) => t.id === selectedTab()) ?? tabs[0] ?? null;
  });

  const displayText = () => activeTab()?.text ?? "Discussion unavailable.";
  const isTruncatable = () => displayText().length > 650 || displayText().split("\n").length > 14;

  return (
    <Show
      when={!(props.loading && !props.afd)}
      fallback={
        <section role="status" aria-label="Loading NWS forecast discussion" class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <Skeleton class="h-6 w-52 max-w-full rounded-lg" />
            <Skeleton class="h-5 w-24 rounded-full" />
          </div>
          <div class="scroll-strip flex items-center gap-1.5 pb-1">
            <For each={[0, 1, 2, 3]}>
              {() => <Skeleton class="h-9 w-24 shrink-0 rounded-full" />}
            </For>
          </div>
          <Skeleton variant="text" lines={6} />
        </section>
      }
    >
      <section class="flex flex-col">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <FileText class="h-4 w-4 text-sage-bright" />
            <h2 class="font-display text-lg font-semibold tracking-tight text-text">{heading()}</h2>
            <Show when={props.onExplain}>
              <InfoHint
                label="What is an NWS Area Forecast Discussion?"
                onClick={() => props.onExplain!()}
              />
            </Show>
          </div>

          <Show when={props.afd?.issuedAt}>
            {(issuedAt) => (
              <span class="num text-[11px] text-muted">
                {formatClockTime(issuedAt(), props.timeZone)}
              </span>
            )}
          </Show>
        </div>

        <Show when={visibleTabs().length > 1}>
          <div class="scroll-strip mt-3 flex items-center gap-1.5 pb-1">
            <For each={visibleTabs()}>
              {(t) => (
                <button
                  type="button"
                  aria-pressed={activeTab()?.id === t.id ? "true" : "false"}
                  onClick={() => {
                    setSelectedTab(t.id);
                    setExpanded(false);
                  }}
                  class={[
                    "min-h-[44px] shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[32px] sm:px-3 sm:py-1",
                    activeTab()?.id === t.id
                      ? "bg-sage-soft text-sage-bright"
                      : "bg-surface-calm text-muted hover:text-text",
                  ]}
                >
                  {t.label}
                </button>
              )}
            </For>
          </div>
        </Show>

        <div class="relative mt-3.5">
          <div
            class={[
              "text-[13px] leading-relaxed text-text-secondary",
              !expanded() && isTruncatable() && "max-h-96 overflow-hidden",
              activeTab()?.id === "raw"
                ? "overflow-x-auto whitespace-pre-wrap font-mono text-xs"
                : "whitespace-pre-line",
            ]}
          >
            {displayText()}
          </div>
          <Show when={!expanded() && isTruncatable()}>
            <div
              aria-hidden="true"
              class="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-bg to-transparent"
            />
          </Show>
        </div>

        <Show when={isTruncatable()}>
          <div class="mt-3">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              class="inline-flex min-h-[44px] cursor-pointer items-center rounded-full bg-surface-calm px-3.5 py-1.5 text-xs font-medium text-text-secondary transition hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:min-h-[32px]"
            >
              {expanded() ? "Show less" : "Read more"}
            </button>
          </div>
        </Show>
      </section>
    </Show>
  );
}
