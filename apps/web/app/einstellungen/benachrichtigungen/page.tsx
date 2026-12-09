import type { Metadata } from "next";
import Link from "next/link";

import { AlertPreferencesForm } from "@/components/AlertPreferencesForm";

export const metadata: Metadata = { title: "Benachrichtigungen – MySeries" };

/** Globale Alert-Einstellungen (geschützt: der Proxy leitet ohne Session-Cookie auf /login um). */
export default function AlertSettingsPage() {
  return (
    <main className="auth-page">
      <h1>Benachrichtigungen</h1>
      <p>
        Lege fest, bei welchen Neuigkeiten zu Titeln in deinen Watchlists du benachrichtigt wirst.
        Pro Titel kannst du auf der Titelseite davon abweichen.
      </p>
      <AlertPreferencesForm />
      <p>
        <Link href="/einstellungen/privatsphaere">Privatsphäre-Einstellungen</Link> ·{" "}
        <Link href="/profil">Zurück zum Profil</Link>
      </p>
    </main>
  );
}
