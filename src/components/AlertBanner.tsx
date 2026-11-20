"use client";

import { useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, ShieldAlert } from "lucide-react";
import type { ActiveAlert } from "@/providers/nws/client";
import { formatClockTime } from "@/lib/types/dashboard";

interface AlertBannerProps {
  readonly alerts: readonly ActiveAlert[];
  readonly degradedSources: readonly string[];
}

function severityStyle(severity: string): string {
  const s = severity.toLowerCase();
  if (s === "extreme" || s === "severe") {
    return "border-rose-500/50 bg-rose-950/50 text-rose-200";
  }
  if (s === "moderate") {
    return "border-amber-500/50 bg-amber-950/40 text-amber-200";
  }
  return "border-sky-500/40 bg-sky-950/40 text-sky-200";
}

export function AlertBanner({ alerts, degradedSources }: AlertBannerProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (alerts.length === 0 && degradedSources.length === 0) return null;

  return (
    <div className="space-y-2">
      {alerts.map((alert) => {
        const isOpen = expandedId === alert.id;
        return (
          <div
            key={alert.id}
            className={`rounded-xl border px-4 py-3 ${severityStyle(alert.severity)}`}
          >
            <button
              type="button"
              onClick={() => setExpandedId(isOpen ? null : alert.id)}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span className="font-semibold">{alert.event}</span>
                {alert.expires && (
                  <span className="font-mono text-xs opacity-80">
                    until {formatClockTime(alert.expires)}
                  </span>
                )}
              </div>
              {isOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0" />
              )}
            </button>
            {isOpen && (
              <div className="mt-3 space-y-2 border-t border-white/10 pt-3 text-xs leading-relaxed opacity-90">
                {alert.headline && <p className="font-medium">{alert.headline}</p>}
                {alert.description && (
                  <p className="whitespace-pre-line">{alert.description}</p>
                )}
                {alert.instruction && (
                  <p className="font-medium">Action: {alert.instruction}</p>
                )}
              </div>
            )}
          </div>
        );
      })}

      {degradedSources.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-200/90">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="font-medium">Partial data:</span>
          <span className="text-amber-200/75">
            {degradedSources.join(" · ")}
          </span>
        </div>
      )}
    </div>
  );
}
