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
        Alerts sind pro Titel standardmässig aus. Schalte sie auf der Titelseite für die Titel ein,
        die dich interessieren. Hier legst du fest, bei welchen Neuigkeiten du für diese Titel
        benachrichtigt wirst.
      </p>
      <AlertPreferencesForm />
    </>
  );
}
