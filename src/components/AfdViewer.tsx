"use client";

import { useState } from "react";
import { FileText } from "lucide-react";
import type { ParsedAfd } from "@/services/afd-parser";
import { formatClockTime } from "@/lib/types/dashboard";

interface AfdViewerProps {
  readonly nwsOffice?: string;
  readonly afd: ParsedAfd | null;
  readonly loading: boolean;
}

type AfdTab = "keyMessages" | "shortTerm" | "longTerm" | "aviation" | "raw";

const TABS: { id: AfdTab; label: string }[] = [
  { id: "keyMessages", label: "Key Messages" },
  { id: "shortTerm", label: "Short Term" },
  { id: "longTerm", label: "Long Term" },
  { id: "aviation", label: "Aviation" },
  { id: "raw", label: "Full AFD" },
];

export function AfdViewer({ nwsOffice = "MPX", afd, loading }: AfdViewerProps) {
  const [tab, setTab] = useState<AfdTab>("keyMessages");

  if (loading && !afd) {
    return (
      <div className="h-72 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
    );
  }

  const getTabText = (): string => {
    if (!afd) return `NWS ${nwsOffice} Area Forecast Discussion is temporarily unavailable.`;
    if (tab === "raw") return afd.rawText;
    if (tab === "keyMessages") {
      return afd.keyMessages ?? afd.discussion ?? afd.shortTerm ?? "No Key Messages section in latest AFD.";
    }
    if (tab === "shortTerm") {
      return afd.shortTerm ?? afd.discussion ?? "No Short Term section in latest AFD.";
    }
    if (tab === "longTerm") {
      return afd.longTerm ?? "No Long Term section in latest AFD.";
    }
    return afd.aviation ?? "No Aviation section in latest AFD.";
  };

  return (
    <section className="flex flex-col rounded-xl border border-slate-800 bg-slate-900/75 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-emerald-300">
            NWS {nwsOffice} Forecast Discussion
          </h2>
        </div>
        {afd && (
          <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
            <span>Issued {formatClockTime(afd.issuedAt)}</span>
            {afd.forecaster && (
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                Forecaster: {afd.forecaster}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5 border-b border-slate-800 pb-2.5">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              tab === t.id
                ? "bg-emerald-500/15 text-emerald-300"
                : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div
        className={`mt-3 max-h-64 overflow-y-auto pr-2 text-xs leading-relaxed text-slate-300 ${
          tab === "raw" ? "font-mono text-[11px] whitespace-pre-wrap" : "whitespace-pre-line"
        }`}
      >
        {getTabText()}
      </div>
    </section>
  );
}
