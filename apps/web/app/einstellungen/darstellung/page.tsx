import type { Metadata } from "next";
import { cookies } from "next/headers";

import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { resolveTheme, THEME_COOKIE } from "@/lib/theme";

export const metadata: Metadata = { title: "Darstellung – MySeries" };

/**
 * Darstellung: Auswahl des Farbthemas (geschützt wie alle /einstellungen/*). Das Thema steht nur im
 * Cookie dieses Browsers, nicht im Konto. Rahmen und Unternavigation liefert
 * app/einstellungen/layout.tsx.
 */
export default async function AppearanceSettingsPage() {
  const theme = resolveTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <>
      <h1>Darstellung</h1>
      <p className="muted">
        Wähle das Farbthema von MySeries. Die Änderung gilt sofort und wird in diesem Browser
        gespeichert.
      </p>
      <ThemeSwitcher initialTheme={theme} />
    </>
  );
}
