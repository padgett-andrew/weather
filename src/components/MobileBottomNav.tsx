import type { JSX } from "@solidjs/web";
import { For } from "solid-js";
import { CloudSun, FileText, type IconProps, Layers, Radar } from "@/components/ui/Icons";
import type { WeatherTab } from "@/lib/types/dashboard";

interface MobileBottomNavProps {
  readonly activeTab: WeatherTab;
  readonly onSelectTab: (tab: WeatherTab) => void;
}

const ITEMS: readonly {
  readonly id: WeatherTab;
  readonly label: string;
  readonly icon: (props: IconProps) => JSX.Element;
}[] = [
  { id: "today", label: "Today", icon: CloudSun },
  { id: "radar", label: "Radar", icon: Radar },
  { id: "models", label: "Models", icon: Layers },
  { id: "discussion", label: "Discussion", icon: FileText },
];

export function MobileBottomNav(props: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Mobile navigation"
      class="safe-pb-bare fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface-glass backdrop-blur-xl md:hidden"
    >
      <div class="mx-auto grid max-w-md grid-cols-4 gap-1 px-2 py-1.5">
        <For each={ITEMS}>
          {(item) => {
            const active = () => props.activeTab === item.id;
            const Icon = item.icon;
            return (
              <button
                type="button"
                aria-current={active() ? "page" : undefined}
                onClick={() => props.onSelectTab(item.id)}
                class={[
                  "flex min-h-[44px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl py-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                  active() ? "bg-accent-soft text-accent-bright" : "text-muted hover:text-text",
                ]}
              >
                <Icon class="h-4 w-4" />
                <span>{item.label}</span>
              </button>
            );
          }}
        </For>
      </div>
    </nav>
  );
}
