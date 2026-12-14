import type { Metadata, Viewport } from "next";
import "@fontsource-variable/fraunces";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";
import { ThemeProvider } from "@/components/ui/ThemeProvider";

export const metadata: Metadata = {
  title: "Weather — apadgett.com",
  description:
    "Nuanced meteorological briefing: beyond 30% rain with ensemble agreement, conditional rainfall intensity, dew point comfort, NEXRAD radar, and NWS forecaster discussions.",
};

export const viewport: Viewport = {
  themeColor: "#0d1016",
};

const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem("weather:theme-preference:v1");var m=p==="light"?"light":p==="auto"&&window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";document.documentElement.classList.toggle("dark",m==="dark");document.documentElement.classList.toggle("light",m==="light");document.documentElement.setAttribute("data-theme",m);}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased selection:bg-accent/25">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
