"use client";

import type { ReactNode } from "react";
import { HelpCircle } from "lucide-react";
import { useTheme } from "./ThemeProvider";

export type SemanticTone =
  | "accent"
  | "sage"
  | "teal"
  | "amber"
  | "violet"
  | "rose"
  | "neutral";

const TONE_CLASSES: Record<SemanticTone, string> = {
  accent: "bg-accent-soft text-accent-bright border-accent/25",
  sage: "bg-sage-soft text-sage-bright border-sage/25",
  teal: "bg-teal-soft text-teal-bright border-teal/25",
  amber: "bg-amber-soft text-amber-bright border-amber/25",
  violet: "bg-violet-soft text-violet-bright border-violet/25",
  rose: "bg-rose-soft text-rose-bright border-rose/25",
  neutral: "bg-surface-elevated text-text-secondary border-border",
};

export function Badge({
  tone = "neutral",
  children,
  className = "",
}: {
  readonly tone?: SemanticTone;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function InfoHint({
  label,
  onClick,
}: {
  readonly label: string;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-muted transition hover:bg-surface-elevated hover:text-accent-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <HelpCircle className="h-3.5 w-3.5" />
    </button>
  );
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  readonly value: T;
  readonly onChange: (val: T) => void;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex rounded-full border border-border bg-surface-calm p-0.5 text-xs"
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`cursor-pointer rounded-full px-3 py-1 font-medium transition-colors ${
              active
                ? "bg-accent-soft text-accent-bright shadow-xs"
                : "text-muted hover:text-text"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Theme-aware palette tokens for Recharts grids, axes, tooltips, and series so
 * charts look harmonious in both Warm Midnight Dark and Alabaster Light modes.
 */
export function useChartTheme() {
  const { resolved } = useTheme();
  const isLight = resolved === "light";

  return {
    isLight,
    grid: isLight ? "rgba(28, 33, 43, 0.08)" : "rgba(255, 255, 255, 0.08)",
    axis: isLight ? "#5e6778" : "#8b95a7",
    tooltipBg: isLight ? "#fcfbf9" : "#151922",
    tooltipBorder: isLight
      ? "rgba(28, 33, 43, 0.14)"
      : "rgba(255, 255, 255, 0.14)",
    tooltipText: isLight ? "#1c212b" : "#f3f1eb",
    accent: isLight ? "#2f6b99" : "#6aa0cc",
    accentBright: isLight ? "#22547c" : "#8cc0ea",
    teal: isLight ? "#2b7a7a" : "#58a6a6",
    sage: isLight ? "#3d7556" : "#6ba382",
    amber: isLight ? "#a87124" : "#d4a056",
    violet: isLight ? "#655299" : "#9b88c9",
    rose: isLight ? "#b84a4f" : "#d9777b",
    muted: isLight ? "#7a8394" : "#7d8798",
  };
}
