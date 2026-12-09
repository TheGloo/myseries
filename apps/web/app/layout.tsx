import type { Metadata } from "next";
import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { resolveTheme, THEME_COOKIE } from "@/lib/theme";

import "./globals.css";

export const metadata: Metadata = {
  title: "MySeries",
  description:
    "Watchlists für Filme und Serien, Alerts bei neuem Content und Profile von Freunden.",
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  // Thema serverseitig aus dem Cookie, damit das HTML bereits mit data-theme ausgeliefert wird
  // (kein Flackern, kein Inline-Script nötig).
  const theme = resolveTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <html lang="de" data-theme={theme}>
      <body>
        <SiteHeader theme={theme} />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
