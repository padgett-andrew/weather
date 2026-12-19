/*
 * @apadgett/design — CSP-Safe External Theme Initializer
 *
 * Include as a blocking `<script src="/theme-init.js"></script>` in `<head>`
 * to prevent flash-of-wrong-theme without `'unsafe-inline'`.
 *
 * Optional attributes on the `<script>` tag:
 *   data-storage-key="my-app-theme"   (default: "pd-theme")
 *   data-default-theme="system"       ("dark" | "light" | "system" | "auto", default: "system")
 *   data-fallback-theme="dark"        ("dark" | "light", default: "dark")
 */
(() => {
  function normalizePref(raw, fallback) {
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
    if (raw === "auto") return "system";
    return fallback;
  }

  function resolveTheme(pref, fallbackTheme) {
    if (pref === "light" || pref === "dark") return pref;
    if (typeof window.matchMedia !== "function") return fallbackTheme;
    if (window.matchMedia("(prefers-color-scheme: light)").matches) return "light";
    if (window.matchMedia("(prefers-color-scheme: dark)").matches) return "dark";
    return fallbackTheme;
  }

  function readStoredPref(storageKey, defaultPref) {
    try {
      return normalizePref(localStorage.getItem(storageKey), defaultPref);
    } catch {
      return defaultPref;
    }
  }

  const script = document.currentScript;
  const storageKey = script?.getAttribute("data-storage-key") || "pd-theme";
  const defaultPref = normalizePref(script?.getAttribute("data-default-theme"), "system");
  const fallbackTheme = script?.getAttribute("data-fallback-theme") === "light" ? "light" : "dark";
  const pref = readStoredPref(storageKey, defaultPref);
  const resolved = resolveTheme(pref, fallbackTheme);

  const root = document.documentElement;
  root.classList.remove("light", "dark");
  root.classList.add(resolved);
  root.setAttribute("data-theme", resolved);
  root.setAttribute("data-theme-preference", pref);

  try {
    if (window.navigator?.standalone) {
      root.classList.add("is-ios-standalone");
    }
  } catch {
    // Ignore restricted navigator environments
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", resolved === "light" ? "#f6f4ef" : "#0d1016");
  }

  const statusMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (statusMeta) {
    statusMeta.setAttribute("content", resolved === "light" ? "default" : "black-translucent");
  }
})();
