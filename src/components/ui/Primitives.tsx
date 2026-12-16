import type { JSX } from "@solidjs/web";
import {
  Badge as DesignBadge,
  SegmentedControl as DesignSegmentedControl,
  Skeleton,
  type BadgeTone,
  type SegmentedOption,
  type SkeletonProps,
} from "@apadgett/design/solid";
import { HelpCircle } from "./Icons";
import { useTheme } from "./ThemeProvider";

export { Skeleton, type SkeletonProps };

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
      class="-m-2.5 inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-muted transition hover:text-accent-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:-m-1.5 sm:h-8 sm:w-8"
    >
      <span class="inline-flex h-6 w-6 items-center justify-center rounded-full transition hover:bg-surface-elevated">
        <HelpCircle class="h-3.5 w-3.5" />
      </span>
    </button>
  );
}

export function SegmentedControl<T extends string>(props: {
  readonly value: T;
  readonly onChange: (val: T) => void;
  readonly options: readonly { readonly value: T; readonly label: string; readonly badge?: number }[];
  readonly ariaLabel?: string;
  readonly class?: string;
}) {
  return (
    <DesignSegmentedControl
      value={props.value}
      onChange={(val) => props.onChange(val)}
      options={[...props.options] as SegmentedOption<T>[]}
      ariaLabel={props.ariaLabel}
      class={
        props.class
          ? `[&_button]:min-w-[44px] sm:[&_button]:min-w-0 ${props.class}`
          : "[&_button]:min-w-[44px] sm:[&_button]:min-w-0"
      }
    />
  );
}

export function useChartTheme() {
  const theme = useTheme();
  return () => {
    const isLight = theme.resolved() === "light";
    return {
      isLight,
      grid: isLight ? "rgba(28, 25, 23, 0.07)" : "rgba(235, 240, 250, 0.06)",
      axis: isLight ? "#555a63" : "#96a1b4",
      tooltipBg: isLight ? "#fcfbf9" : "#151922",
      tooltipBorder: isLight ? "rgba(28, 25, 23, 0.14)" : "rgba(235, 240, 250, 0.13)",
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
