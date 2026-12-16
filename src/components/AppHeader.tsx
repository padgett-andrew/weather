import { For, Show } from "solid-js";
import { ChevronDown, MapPin, Moon, RefreshCw, Sun } from "@/components/ui/Icons";
import { useTheme } from "@/components/ui/ThemeProvider";
import type { LocationConfig } from "@/lib/config/locations";

export type WeatherTab = "today" | "radar" | "models" | "discussion";

export const WEATHER_TABS: readonly {
  readonly id: WeatherTab;
  readonly label: string;
}[] = [
  { id: "today", label: "Today" },
  { id: "radar", label: "Radar" },
  { id: "models", label: "Models" },
  { id: "discussion", label: "Discussion" },
];

const TAB_TITLES: Record<WeatherTab, string> = {
  today: "Today",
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
  const theme = useTheme();

  return (
    <header
      class="sticky top-0 z-30 border-b border-border bg-surface-glass backdrop-blur-xl"
      style={{ "padding-top": "var(--safe-top)" }}
    >
      <div class="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6 sm:py-3">
        <div class="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => props.onSelectTab("today")}
            class="flex min-h-[44px] min-w-0 cursor-pointer items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:min-h-0"
          >
            <span
              class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent font-display text-xs font-bold text-on-accent shadow-xs"
              aria-hidden="true"
            >
              W
            </span>
            <h1 class="truncate font-display text-base font-semibold tracking-tight text-text sm:text-[22px]">
              {TAB_TITLES[props.activeTab]}
            </h1>
          </button>
          <a
            href="https://apadgett.com"
            class="hidden items-center gap-1 rounded-full bg-surface-calm px-2.5 py-1 text-[11px] font-medium text-muted transition hover:bg-surface-elevated hover:text-text lg:inline-flex"
          >
            <span class="h-1.5 w-1.5 rounded-full bg-accent" />
            apadgett.com
          </a>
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
                  class={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    active()
                      ? "bg-surface-elevated text-text shadow-xs"
                      : "text-text-secondary hover:text-text"
                  }`}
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
            class="inline-flex h-11 max-w-[132px] cursor-pointer items-center gap-1.5 rounded-full bg-surface-calm px-3 text-xs font-medium text-text transition hover:bg-surface-elevated sm:h-9 sm:max-w-[220px]"
            aria-label="Change location"
          >
            <MapPin class="h-3.5 w-3.5 shrink-0 text-accent-bright" />
            <span class="truncate">
              {props.activeLocation.name}, {props.activeLocation.state}
            </span>
            <ChevronDown class="h-3 w-3 shrink-0 text-muted" />
          </button>

          <button
            type="button"
            onClick={() => props.onRefresh()}
            disabled={props.loading}
            aria-label="Refresh forecast data"
            title="Refresh live weather data"
            class="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-surface-calm text-text-secondary transition hover:bg-surface-elevated hover:text-text disabled:opacity-50 sm:h-9 sm:w-9"
          >
            <RefreshCw
              class={`h-4 w-4 sm:h-3.5 sm:w-3.5 ${props.loading ? "animate-spin motion-reduce:animate-none text-accent-bright" : ""}`}
            />
          </button>

          <button
            type="button"
            onClick={() => theme.toggle()}
            aria-label="Toggle theme"
            title="Switch Warm Midnight / Alabaster Light"
            class="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-surface-calm text-text-secondary transition hover:bg-surface-elevated hover:text-text sm:h-9 sm:w-9"
          >
            <Show when={theme.resolved() === "dark"} fallback={<Moon class="h-4 w-4" />}>
              <Sun class="h-4 w-4" />
            </Show>
          </button>
        </div>
      </div>
    </header>
  );
}
