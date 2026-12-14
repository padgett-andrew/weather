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
    return "border-rose/35 bg-rose-soft text-rose-bright";
  }
  if (s === "moderate") {
    return "border-amber/35 bg-amber-soft text-amber-bright";
  }
  return "border-accent/30 bg-accent-soft text-accent-bright";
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
            className={`rounded-2xl border px-4 py-3 ${severityStyle(alert.severity)}`}
          >
            <button
              type="button"
              onClick={() => setExpandedId(isOpen ? null : alert.id)}
              className="flex w-full cursor-pointer items-center justify-between gap-3 text-left"
            >
              <div className="flex flex-wrap items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span className="font-display text-sm font-semibold">
                  {alert.event}
                </span>
                {alert.expires && (
                  <span className="num text-xs opacity-80">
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
              <div className="mt-3 space-y-2 border-t border-border pt-3 text-xs leading-relaxed text-text-secondary">
                {alert.headline && (
                  <p className="font-semibold text-text">{alert.headline}</p>
                )}
                {alert.description && (
                  <p className="whitespace-pre-line">{alert.description}</p>
                )}
                {alert.instruction && (
                  <p className="font-medium text-text">
                    Action: {alert.instruction}
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })}

      {degradedSources.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber/30 bg-amber-soft px-3.5 py-2 text-xs text-amber-bright">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span className="font-semibold">Partial upstream data:</span>
          <span className="opacity-90">{degradedSources.join(" · ")}</span>
        </div>
      )}
    </div>
  );
}
