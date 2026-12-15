import { render } from "@solidjs/web";
import { DashboardClient } from "@/components/DashboardClient";
import { ThemeProvider } from "@/components/ui/ThemeProvider";
import "@/app/globals.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Missing #root element");
}

render(
  () => (
    <ThemeProvider>
      <DashboardClient />
    </ThemeProvider>
  ),
  root
);
