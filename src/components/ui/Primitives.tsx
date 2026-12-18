import {
  type BadgeTone,
  Badge as DesignBadge,
  SegmentedControl as DesignSegmentedControl,
  type SegmentedOption,
  Skeleton,
} from "@apadgett/design/solid";
import { type ChartThemePalette, getChartTheme } from "@apadgett/design/tokens";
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
      class={props.class}
    />
  );
}

export function useChartTheme(): () => ChartThemePalette {
  const theme = useTheme();
  return () => getChartTheme(theme.resolved(), "cerulean");
}
