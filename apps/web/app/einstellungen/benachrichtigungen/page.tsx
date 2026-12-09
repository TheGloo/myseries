import type { Metadata } from "next";

import { AlertPreferencesForm } from "@/components/AlertPreferencesForm";

export const metadata: Metadata = { title: "Benachrichtigungen – MySeries" };

/**
 * Globale Alert-Einstellungen (geschützt: der Proxy leitet ohne Session-Cookie auf /login um).
 * Rahmen und Unternavigation liefert app/einstellungen/layout.tsx.
 */
export default function AlertSettingsPage() {
  return (
    <>
      <h1>Benachrichtigungen</h1>
      <p className="muted">
        Lege fest, bei welchen Neuigkeiten zu Titeln in deinen Watchlists du benachrichtigt wirst.
        Pro Titel kannst du auf der Titelseite davon abweichen.
      </p>
      <AlertPreferencesForm />
    </>
  );
}
