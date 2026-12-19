import {
  type BadgeTone,
  Badge as DesignBadge,
  SegmentedControl as DesignSegmentedControl,
  type SegmentedOption,
  Skeleton,
  useTheme,
} from "@apadgett/design/solid";
import { type ChartThemePalette, getChartTheme } from "@apadgett/design/tokens";
import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import type { SemanticTone } from "@/lib/types/weather";
import { HelpCircle } from "./Icons";

export { Skeleton };

export function Badge(props: {
  readonly tone?: SemanticTone;
  readonly children: JSX.Element;
  readonly class?: string;
}) {
  return (
    <DesignBadge tone={(props.tone ?? "neutral") as BadgeTone} class={props.class}>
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

export function MetricTile(props: {
  readonly label: string;
  readonly value: string;
  readonly sub?: string | null;
  readonly icon?: JSX.Element;
  readonly valIcon?: JSX.Element;
  readonly subIcon?: JSX.Element;
  readonly accent?: string;
  readonly compact?: boolean;
  readonly onExplain?: () => void;
  readonly explainLabel?: string;
}) {
  return (
    <div class={["tonal-tile", props.compact ? "px-3 py-2.5" : "px-3.5 py-3"]}>
      <div class="flex items-center justify-between gap-1">
        <span class="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted">
          {props.icon}
          <span>{props.label}</span>
        </span>
        <Show when={props.onExplain && props.explainLabel}>
          <InfoHint label={props.explainLabel!} onClick={() => props.onExplain!()} />
        </Show>
      </div>
      <div
        class={[
          "num mt-1 flex items-center gap-1 font-semibold",
          props.compact ? "text-xs" : "text-sm",
          props.accent ?? "text-text",
        ]}
      >
        {props.valIcon}
        <span class="truncate">{props.value}</span>
      </div>
      <Show when={props.sub}>
        {(s) => (
          <div class="num mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted">
            {props.subIcon}
            <span class="truncate">{s()}</span>
          </div>
        )}
      </Show>
    </div>
  );
}

export function useChartTheme(): () => ChartThemePalette {
  const theme = useTheme();
  return () => getChartTheme(theme.resolved(), "cerulean");
}
