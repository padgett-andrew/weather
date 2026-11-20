import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MSP Meteo — Minneapolis Meteorological Dashboard",
  description:
    "Ensemble spread, NWS MPX forecast discussions, winter thermal profiles, and KMPX NEXRAD radar for the Twin Cities.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen antialiased selection:bg-sky-500/30">
        {children}
      </body>
    </html>
  );
}
