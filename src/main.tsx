import { ThemeProvider } from "@apadgett/design/solid";
import { render } from "@solidjs/web";
import { DashboardClient } from "@/components/DashboardClient";
import { initClientTelemetry } from "@/lib/telemetry";
import "@/app/globals.css";

initClientTelemetry();

const root = document.getElementById("root");
if (!root) {
  throw new Error("Missing #root element");
}

render(
  () => (
    <ThemeProvider
      storageKey="weather:theme-preference:v1"
      defaultPreference="dark"
      fallbackTheme="dark"
    >
      <DashboardClient />
    </ThemeProvider>
  ),
  root
);
