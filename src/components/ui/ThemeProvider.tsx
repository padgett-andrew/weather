import {
  ThemeProvider as DesignThemeProvider,
  type ResolvedTheme,
  useTheme as useDesignTheme,
} from "@apadgett/design/solid";
import type { ParentProps } from "solid-js";

export type ThemePreference = "dark" | "light" | "auto";
export type { ResolvedTheme };

export function ThemeProvider(props: ParentProps) {
  return (
    <DesignThemeProvider
      storageKey="weather:theme-preference:v1"
      defaultPreference="dark"
      fallbackTheme="dark"
    >
      {props.children}
    </DesignThemeProvider>
  );
}

export function useTheme() {
  const ctx = useDesignTheme();
  return {
    preference: (): ThemePreference => {
      const p = ctx.preference();
      return p === "system" ? "auto" : p;
    },
    resolved: (): ResolvedTheme => ctx.resolved(),
    setPreference: (pref: ThemePreference) => ctx.setPreference(pref),
    toggle: ctx.toggle,
  };
}
