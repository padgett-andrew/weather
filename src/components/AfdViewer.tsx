import { createSignal, For, Show } from "solid-js";
import { FileText } from "@/components/ui/Icons";
import { Badge, InfoHint, Skeleton } from "@/components/ui/Primitives";
import { formatClockTime } from "@/lib/types/dashboard";
import type { ParsedAfd } from "@/services/afd-parser";

interface AfdViewerProps {
  readonly nwsOffice?: string;
  readonly afd: ParsedAfd | null;
  readonly loading: boolean;
  readonly onExplain?: () => void;
}

type AfdTab = "keyMessages" | "shortTerm" | "longTerm" | "aviation" | "raw";

const TABS: readonly { readonly id: AfdTab; readonly label: string }[] = [
  { id: "keyMessages", label: "Key Messages" },
  { id: "shortTerm", label: "Short Term" },
  { id: "longTerm", label: "Long Term" },
  { id: "aviation", label: "Aviation" },
  { id: "raw", label: "Full AFD" },
];

export function AfdViewer(props: AfdViewerProps) {
  const [tab, setTab] = createSignal<AfdTab>("keyMessages");
  const [expanded, setExpanded] = createSignal(false);
  const office = () => props.nwsOffice ?? "MPX";

  const getTabText = (): string => {
    const afd = props.afd;
    if (!afd) {
      return `NWS ${office()} Area Forecast Discussion is temporarily unavailable.`;
    }
    const current = tab();
    if (current === "raw") return afd.rawText;
    if (current === "keyMessages") {
      return (
        afd.keyMessages ??
        afd.discussion ??
        afd.shortTerm ??
        "No Key Messages section in latest AFD."
      );
    }
    if (current === "shortTerm") {
      return afd.shortTerm ?? afd.discussion ?? "No Short Term section in latest AFD.";
    }
    if (current === "longTerm") {
      return afd.longTerm ?? "No Long Term section in latest AFD.";
    }
    return afd.aviation ?? "No Aviation section in latest AFD.";
  };

  return (
    <Show
      when={!(props.loading && !props.afd)}
      fallback={
        <section
          role="status"
          aria-label="Loading NWS Area Forecast Discussion"
          class="space-y-4 border-t border-border/60 pt-7 sm:pt-8"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <Skeleton class="h-6 w-60 max-w-full rounded-lg" />
            <Skeleton class="h-6 w-32 rounded-full" />
          </div>
          <div class="scroll-strip flex items-center gap-1.5 pb-1">
            <For each={[0, 1, 2, 3, 4]}>
              {() => <Skeleton class="h-9 w-24 shrink-0 rounded-full" />}
            </For>
          </div>
          <Skeleton variant="text" lines={6} />
        </section>
      }
    >
      <section class="flex flex-col border-t border-border/60 pt-7 sm:pt-8">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <FileText class="h-4 w-4 text-sage-bright" />
            <h2 class="font-display text-lg font-semibold tracking-tight text-text">
              NWS {office()} Area Forecast Discussion
            </h2>
            <Show when={props.onExplain}>
              <InfoHint
                label="What is an NWS Area Forecast Discussion?"
                onClick={() => props.onExplain!()}
              />
            </Show>
          </div>

          <Show when={props.afd}>
            {(afd) => (
              <div class="num flex flex-wrap items-center gap-2 text-[11px] text-muted">
                <span>Issued {formatClockTime(afd().issuedAt)}</span>
                <Show when={afd().forecaster}>
                  {(f) => <Badge tone="sage">Forecaster: {f()}</Badge>}
                </Show>
              </div>
            )}
          </Show>
        </div>

        <div class="scroll-strip mt-3 flex items-center gap-1.5 pb-1">
          <For each={TABS}>
            {(t) => (
              <button
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setExpanded(false);
                }}
                class={`min-h-[44px] shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors sm:min-h-[32px] sm:px-3 sm:py-1 ${
                  tab() === t.id
                    ? "bg-sage-soft text-sage-bright"
                    : "bg-surface-calm text-muted hover:text-text"
                }`}
              >
                {t.label}
              </button>
            )}
          </For>
        </div>

        <div
          class={`mt-3.5 text-[13px] leading-relaxed text-text-secondary ${
            expanded() ? "" : "max-h-96 overflow-hidden"
          } ${
            tab() === "raw"
              ? "overflow-x-auto whitespace-pre-wrap font-mono text-xs"
              : "whitespace-pre-line"
          }`}
        >
          {getTabText()}
        </div>

        <Show when={getTabText().length > 650}>
          <div class="mt-3">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              class="inline-flex min-h-[44px] cursor-pointer items-center rounded-full bg-surface-calm px-3.5 py-1.5 text-xs font-medium text-text-secondary transition hover:bg-surface-elevated hover:text-text sm:min-h-[32px]"
            >
              {expanded() ? "Show less" : "Read full section"}
            </button>
          </div>
        </Show>
      </section>
    </Show>
  );
}
