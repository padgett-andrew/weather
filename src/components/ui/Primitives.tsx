import {
  type BadgeTone,
  Badge as DesignBadge,
  SegmentedControl as DesignSegmentedControl,
  type SegmentedOption,
  Skeleton,
} from "@apadgett/design/solid";
import type { JSX } from "@solidjs/web";
import type { SemanticTone } from "@/lib/types/weather";
import { HelpCircle } from "./Icons";
import { useTheme } from "./ThemeProvider";

export { Skeleton };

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
  readonly options: readonly {
    readonly value: T;
    readonly label: string;
    readonly badge?: number;
  }[];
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

const LIGHT_CHART_THEME = {
  isLight: true,
  grid: "rgba(28, 25, 23, 0.07)",
  axis: "#555a63",
  tooltipBg: "#fcfbf9",
  tooltipBorder: "rgba(28, 25, 23, 0.14)",
  tooltipText: "#1c1e22",
  accent: "#2f6b99",
  accentBright: "#22547c",
  teal: "#1d605d",
  sage: "#376a54",
  amber: "#7a4d10",
  violet: "#5c4a97",
  rose: "#983241",
  muted: "#5d626b",
} as const;

const DARK_CHART_THEME = {
  isLight: false,
  grid: "rgba(235, 240, 250, 0.06)",
  axis: "#96a1b4",
  tooltipBg: "#151922",
  tooltipBorder: "rgba(235, 240, 250, 0.13)",
  tooltipText: "#edf0f5",
  accent: "#6aa0cc",
  accentBright: "#8cc0ea",
  teal: "#6ec2b9",
  sage: "#58a484",
  amber: "#dfb267",
  violet: "#afa2e8",
  rose: "#e5929a",
  muted: "#8e99ad",
} as const;

export function getWeatherChartTheme(isLight: boolean) {
  return isLight ? LIGHT_CHART_THEME : DARK_CHART_THEME;
}

export function useChartTheme() {
  const theme = useTheme();
  return () => getWeatherChartTheme(theme.resolved() === "light");
}
