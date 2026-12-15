/*
 * @apadgett/design — CSP-Safe External Theme Initializer
 *
 * Include as a blocking `<script src="/theme-init.js"></script>` in `<head>`
 * to prevent flash-of-wrong-theme without `'unsafe-inline'`.
 *
 * Optional attributes on the `<script>` tag:
 *   data-storage-key="my-app-theme"   (default: "pd-theme")
 *   data-default-theme="system"       ("dark" | "light" | "system", default: "system")
 *   data-fallback-theme="dark"        ("dark" | "light", default: "dark")
 */
(function () {
  var script = document.currentScript;
  var storageKey = (script && script.getAttribute("data-storage-key")) || "pd-theme";
  var defaultPref = (script && script.getAttribute("data-default-theme")) || "system";
  var fallbackTheme = (script && script.getAttribute("data-fallback-theme")) || "dark";

  var pref = defaultPref;
  try {
    var saved = localStorage.getItem(storageKey);
    if (saved === "light" || saved === "dark" || saved === "system" || saved === "auto") {
      pref = saved === "auto" ? "system" : saved;
    }
  } catch (_) {
    pref = defaultPref;
  }

  var resolved = fallbackTheme;
  if (pref === "light" || pref === "dark") {
    resolved = pref;
  } else if (typeof window.matchMedia === "function") {
    resolved = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }

  var root = document.documentElement;
  root.classList.remove("light", "dark");
  root.classList.add(resolved);
  root.setAttribute("data-theme", resolved);
  root.setAttribute("data-theme-preference", pref);

  var metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", resolved === "light" ? "#f6f4ef" : "#0d1016");
  }
})();
