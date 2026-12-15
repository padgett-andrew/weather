import type { JSX } from "@solidjs/web";
import { For } from "solid-js";
import { Badge as DesignBadge, type BadgeTone } from "@apadgett/design/solid";
import { HelpCircle } from "./Icons";
import { useTheme } from "./ThemeProvider";

export type SemanticTone = "accent" | "sage" | "teal" | "amber" | "violet" | "rose" | "neutral";

export function Badge(props: {
  readonly tone?: SemanticTone;
  readonly children: JSX.Element;
  readonly class?: string;
  readonly className?: string;
}) {
  return (
    <DesignBadge
      tone={(props.tone ?? "neutral") as BadgeTone}
      class={props.class ?? props.className}
    >
      {props.children}
    </DesignBadge>
  );
}

export function InfoHint(props: { readonly label: string; readonly onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={() => props.onClick()}
      aria-label={props.label}
      title={props.label}
      class="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-muted transition hover:bg-surface-elevated hover:text-accent-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <HelpCircle class="h-3.5 w-3.5" />
    </button>
  );
}

export function SegmentedControl<T extends string>(props: {
  readonly value: T;
  readonly onChange: (val: T) => void;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={props.ariaLabel}
      class="inline-flex rounded-full border border-border bg-surface-calm p-0.5 text-xs"
    >
      <For each={props.options}>
        {(opt) => {
          const active = () => props.value === opt.value;
          return (
            <button
              type="button"
              role="tab"
              aria-selected={active() ? "true" : "false"}
              onClick={() => props.onChange(opt.value)}
              class={`cursor-pointer rounded-full px-3 py-1 font-medium transition-colors ${
                active()
                  ? "bg-accent-soft text-accent-bright shadow-xs"
                  : "text-muted hover:text-text"
              }`}
            >
              {opt.label}
            </button>
          );
        }}
      </For>
    </div>
  );
}

export function useChartTheme() {
  const theme = useTheme();
  return () => {
    const isLight = theme.resolved() === "light";
    return {
      isLight,
      grid: isLight ? "rgba(28, 25, 23, 0.08)" : "rgba(235, 240, 250, 0.07)",
      axis: isLight ? "#555a63" : "#96a1b4",
      tooltipBg: isLight ? "#fcfbf9" : "#151922",
      tooltipBorder: isLight ? "rgba(28, 25, 23, 0.14)" : "rgba(235, 240, 250, 0.14)",
      tooltipText: isLight ? "#1c1e22" : "#edf0f5",
      accent: isLight ? "#2f6b99" : "#6aa0cc",
      accentBright: isLight ? "#22547c" : "#8cc0ea",
      teal: isLight ? "#1d605d" : "#6ec2b9",
      sage: isLight ? "#376a54" : "#58a484",
      amber: isLight ? "#7a4d10" : "#dfb267",
      violet: isLight ? "#5c4a97" : "#afa2e8",
      rose: isLight ? "#983241" : "#e5929a",
      muted: isLight ? "#5d626b" : "#8e99ad",
    };
  };
}
