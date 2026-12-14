"use client";

import { useState } from "react";
import { FileText } from "lucide-react";
import type { ParsedAfd } from "@/services/afd-parser";
import { formatClockTime } from "@/lib/types/dashboard";
import { Badge, InfoHint } from "@/components/ui/Primitives";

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

export function AfdViewer({
  nwsOffice = "MPX",
  afd,
  loading,
  onExplain,
}: AfdViewerProps) {
  const [tab, setTab] = useState<AfdTab>("keyMessages");

  if (loading && !afd) {
    return (
      <div className="h-72 animate-pulse rounded-2xl border border-border bg-surface/70" />
    );
  }

  const getTabText = (): string => {
    if (!afd) {
      return `NWS ${nwsOffice} Area Forecast Discussion is temporarily unavailable.`;
    }
    if (tab === "raw") return afd.rawText;
    if (tab === "keyMessages") {
      return (
        afd.keyMessages ??
        afd.discussion ??
        afd.shortTerm ??
        "No Key Messages section in latest AFD."
      );
    }
    if (tab === "shortTerm") {
      return (
        afd.shortTerm ?? afd.discussion ?? "No Short Term section in latest AFD."
      );
    }
    if (tab === "longTerm") {
      return afd.longTerm ?? "No Long Term section in latest AFD.";
    }
    return afd.aviation ?? "No Aviation section in latest AFD.";
  };

  return (
    <section className="sanctuary-card flex flex-col p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-sage-bright" />
          <h2 className="font-display text-base font-semibold tracking-tight text-text">
            NWS {nwsOffice} Area Forecast Discussion
          </h2>
          {onExplain && (
            <InfoHint
              label="What is an NWS Area Forecast Discussion?"
              onClick={onExplain}
            />
          )}
        </div>

        {afd && (
          <div className="num flex flex-wrap items-center gap-2 text-[11px] text-muted">
            <span>Issued {formatClockTime(afd.issuedAt)}</span>
            {afd.forecaster && (
              <Badge tone="sage">Forecaster: {afd.forecaster}</Badge>
            )}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5 border-b border-border pb-3">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              tab === t.id
                ? "bg-sage-soft text-sage-bright"
                : "text-muted hover:bg-surface-elevated hover:text-text"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div
        className={`mt-3.5 max-h-80 overflow-y-auto pr-2 text-xs leading-relaxed text-text-secondary ${
          tab === "raw"
            ? "font-mono text-[11px] whitespace-pre-wrap"
            : "whitespace-pre-line"
        }`}
      >
        {getTabText()}
      </div>
    </section>
  );
}
