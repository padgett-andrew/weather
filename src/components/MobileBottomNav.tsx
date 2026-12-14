"use client";

import { CloudSun, FileText, Layers, Radar } from "lucide-react";
import type { WeatherTab } from "./AppHeader";

interface MobileBottomNavProps {
  readonly activeTab: WeatherTab;
  readonly onSelectTab: (tab: WeatherTab) => void;
}

const ITEMS: readonly {
  readonly id: WeatherTab;
  readonly label: string;
  readonly icon: typeof CloudSun;
}[] = [
  { id: "today", label: "Today", icon: CloudSun },
  { id: "radar", label: "Radar", icon: Radar },
  { id: "models", label: "Models", icon: Layers },
  { id: "discussion", label: "Discussion", icon: FileText },
];

export function MobileBottomNav({
  activeTab,
  onSelectTab,
}: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface-glass backdrop-blur-xl md:hidden"
      style={{ paddingBottom: "var(--safe-bottom)" }}
    >
      <div className="mx-auto grid max-w-md grid-cols-4 gap-1 px-2 py-1.5">
        {ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onSelectTab(id)}
              className={`flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 text-[11px] font-medium transition-colors ${
                active
                  ? "bg-accent-soft text-accent-bright"
                  : "text-muted hover:text-text"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
