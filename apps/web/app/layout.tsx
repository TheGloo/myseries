import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { resolveTheme, THEME_BACKGROUNDS, THEME_COOKIE } from "@/lib/theme";

import "./globals.css";

export const metadata: Metadata = {
  title: "MySeries",
  description:
    "Watchlists für Filme und Serien, Alerts bei neuem Content und Profile von Freunden.",
  applicationName: "MySeries",
  // iOS: Als App vom Homescreen gestartet ohne Safari-Leiste, Titel unter dem Icon.
  appleWebApp: { capable: true, title: "MySeries", statusBarStyle: "black" },
};

/** Farbe der Browserleiste bzw. Statusleiste der installierten App (wie der Seitenhintergrund). */
export async function generateViewport(): Promise<Viewport> {
  const theme = resolveTheme((await cookies()).get(THEME_COOKIE)?.value);
  return { themeColor: THEME_BACKGROUNDS[theme] };
}

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  // Thema serverseitig aus dem Cookie, damit das HTML bereits mit data-theme ausgeliefert wird
  // (kein Flackern, kein Inline-Script nötig).
  const theme = resolveTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <html lang="de" data-theme={theme}>
      <body>
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
