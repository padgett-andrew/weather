"use client";

import {
  ChevronDown,
  MapPin,
  Moon,
  RefreshCw,
  Sun,
} from "lucide-react";
import type { LocationConfig } from "@/lib/config/locations";
import { useTheme } from "@/components/ui/ThemeProvider";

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

export function AppHeader({
  activeTab,
  onSelectTab,
  activeLocation,
  onOpenLocations,
  onRefresh,
  loading,
}: AppHeaderProps) {
  const { resolved, toggle } = useTheme();

  return (
    <header
      className="sticky top-0 z-30 border-b border-border bg-surface-glass backdrop-blur-xl"
      style={{ paddingTop: "var(--safe-top)" }}
    >
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-2.5 px-4 py-3">
        {/* Brand Monogram + Editorial Active Tab Title */}
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => onSelectTab("today")}
            className="flex cursor-pointer items-center gap-2.5 focus-visible:outline-none"
          >
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent font-display text-xs font-bold text-on-accent shadow-xs"
              aria-hidden="true"
            >
              W
            </span>
            <h1 className="font-display text-xl font-semibold tracking-tight text-text sm:text-[22px]">
              {TAB_TITLES[activeTab]}
            </h1>
          </button>
          <a
            href="https://apadgett.com"
            className="hidden items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted transition hover:border-border-strong hover:text-text lg:inline-flex"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            apadgett.com
          </a>
        </div>

        {/* Desktop 4-Tab Pill Navigation */}
        <nav
          aria-label="Primary weather views"
          className="hidden items-center gap-1 rounded-full border border-border bg-surface p-1 md:flex"
        >
          {WEATHER_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => onSelectTab(tab.id)}
                className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-accent-soft text-accent-bright"
                    : "text-text-secondary hover:bg-surface-elevated hover:text-text"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Right Controls: Location Pill, Refresh, Theme Toggle */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onOpenLocations}
            className="inline-flex h-9 max-w-[165px] cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-text transition hover:bg-surface-hover sm:max-w-[220px]"
            aria-label="Change location"
          >
            <MapPin className="h-3.5 w-3.5 shrink-0 text-accent-bright" />
            <span className="truncate">
              {activeLocation.name}, {activeLocation.state}
            </span>
            <ChevronDown className="h-3 w-3 shrink-0 text-muted" />
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh forecast data"
            title="Refresh live weather data"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-surface-elevated text-text-secondary transition hover:bg-surface-hover hover:text-text disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin text-accent-bright" : ""}`}
            />
          </button>

          <button
            type="button"
            onClick={toggle}
            aria-label="Toggle theme"
            title="Switch Warm Midnight / Alabaster Light"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-border-strong bg-surface-elevated text-text-secondary transition hover:bg-surface-hover hover:text-text"
          >
            {resolved === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
