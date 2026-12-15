import { createSignal, For, Show } from "solid-js";
import { FileText } from "@/components/ui/Icons";
import { Badge, InfoHint } from "@/components/ui/Primitives";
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
      fallback={<div class="h-72 animate-pulse rounded-2xl border border-border bg-surface/70" />}
    >
      <section class="sanctuary-card flex flex-col p-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <FileText class="h-4 w-4 text-sage-bright" />
            <h2 class="font-display text-base font-semibold tracking-tight text-text">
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

        <div class="mt-3 flex flex-wrap gap-1.5 border-b border-border pb-3">
          <For each={TABS}>
            {(t) => (
              <button
                type="button"
                onClick={() => setTab(t.id)}
                class={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  tab() === t.id
                    ? "bg-sage-soft text-sage-bright"
                    : "text-muted hover:bg-surface-elevated hover:text-text"
                }`}
              >
                {t.label}
              </button>
            )}
          </For>
        </div>

        <div
          class={`mt-3.5 max-h-80 overflow-y-auto pr-2 text-xs leading-relaxed text-text-secondary ${
            tab() === "raw" ? "whitespace-pre-wrap font-mono text-[11px]" : "whitespace-pre-line"
          }`}
        >
          {getTabText()}
        </div>
      </section>
    </Show>
  );
}
