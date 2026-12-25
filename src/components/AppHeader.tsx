import { ThemeToggleButton } from "@apadgett/design/solid";
import { For } from "solid-js";
import { ChevronDown, MapPin, RotateCcw } from "@/components/ui/Icons";
import type { LocationConfig } from "@/lib/config/locations";
import type { WeatherTab } from "@/lib/types/dashboard";
import { useTempUnit } from "@/lib/units-preference";
import { WeatherBrandMark } from "./WeatherIcon";

const WEATHER_TABS: readonly {
  readonly id: WeatherTab;
  readonly label: string;
}[] = [
  { id: "today", label: "Today" },
  { id: "radar", label: "Radar" },
  { id: "models", label: "Models" },
  { id: "discussion", label: "Discussion" },
];

const TAB_TITLES: Record<WeatherTab, string> = {
  today: "Weather",
  radar: "Radar",
  models: "Models",
  discussion: "Discussion",
};

interface AppHeaderProps {
  readonly activeTab: WeatherTab;
  readonly onSelectTab: (tab: WeatherTab) => void;
  readonly activeLocation: LocationConfig;
  readonly onOpenLocations: () => void;
  readonly onRefresh: () => void;
  readonly loading: boolean;
}

export function AppHeader(props: AppHeaderProps) {
  const tempUnit = useTempUnit();

  return (
    <header class="safe-pt sticky top-0 z-30 border-b border-border bg-surface-glass backdrop-blur-xl">
      <div class="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6 sm:py-3">
        <div class="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => props.onSelectTab("today")}
            class="flex min-h-[44px] min-w-0 cursor-pointer items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:min-h-0"
          >
            <WeatherBrandMark class="h-7 w-7 shrink-0" />
            <span class="truncate font-display text-base font-semibold tracking-tight text-text sm:text-[21px]">
              <span class="md:hidden">{TAB_TITLES[props.activeTab]}</span>
              <span class="hidden md:inline">Weather</span>
            </span>
          </button>
        </div>

        <nav
          aria-label="Primary weather views"
          class="hidden items-center gap-1 rounded-full bg-surface-calm p-1 md:flex"
        >
          <For each={WEATHER_TABS}>
            {(tab) => {
              const active = () => props.activeTab === tab.id;
              return (
                <button
                  type="button"
                  aria-current={active() ? "page" : undefined}
                  onClick={() => props.onSelectTab(tab.id)}
                  class={[
                    "cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                    active()
                      ? "bg-surface-elevated text-text shadow-xs"
                      : "text-text-secondary hover:text-text",
                  ]}
                >
                  {tab.label}
                </button>
              );
            }}
          </For>
        </nav>

        <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => props.onOpenLocations()}
            class="inline-flex h-11 max-w-[165px] cursor-pointer items-center gap-1.5 rounded-full bg-surface-calm px-3 text-xs font-medium text-text transition hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:h-9 sm:max-w-[240px]"
            aria-label={`${props.activeLocation.name}, ${props.activeLocation.state} — Change location`}
          >
            <MapPin class="h-3.5 w-3.5 shrink-0 text-accent-bright" />
            <span class="truncate">
              {props.activeLocation.name}, {props.activeLocation.state}
            </span>
            <kbd
              aria-hidden="true"
              class="label-micro hidden rounded bg-surface-elevated px-1.5 py-0.5 text-muted sm:inline"
            >
              ⌘K
            </kbd>
            <ChevronDown class="h-3 w-3 shrink-0 text-muted" />
          </button>

          <button
            type="button"
            onClick={() => tempUnit.toggleUnit()}
            aria-label={`°${tempUnit.unit()} — switch to °${tempUnit.unit() === "F" ? "C" : "F"}`}
            title={`Switch to °${tempUnit.unit() === "F" ? "C" : "F"}`}
            class="num hidden h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-surface-calm text-xs font-semibold text-text-secondary transition hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:inline-flex"
          >
            °{tempUnit.unit()}
          </button>

          <button
            type="button"
            onClick={() => props.onRefresh()}
            disabled={props.loading}
            aria-label="Refresh weather"
            title="Refresh weather"
            class="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-surface-calm text-text-secondary transition hover:bg-surface-elevated hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-60 sm:h-9 sm:w-9"
          >
            <RotateCcw
              class={["h-4 w-4", props.loading && "animate-spin motion-reduce:animate-none"]}
            />
          </button>

          <ThemeToggleButton class="rounded-full border-0 bg-surface-calm hover:bg-surface-elevated sm:h-9 sm:w-9" />
        </div>
      </div>
    </header>
  );
}
