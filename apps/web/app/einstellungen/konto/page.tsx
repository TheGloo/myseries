import type { Metadata } from "next";

import { DeleteAccountForm } from "@/components/DeleteAccountForm";

import styles from "./page.module.css";

export const metadata: Metadata = { title: "Konto – MySeries" };

/** Pfad des Datenexports (GET /api/me/export liefert eine JSON-Datei als Download). */
const EXPORT_HREF = "/api/me/export";

/**
 * Konto: Datenexport und Löschen des Kontos (geschützt wie alle /einstellungen/*). Rahmen und
 * Unternavigation liefert app/einstellungen/layout.tsx.
 */
export default function AccountSettingsPage() {
  return (
    <>
      <h1>Konto</h1>
      <p className="muted">Lade deine Daten herunter oder lösche dein Konto.</p>

      <section className={styles.section} aria-labelledby="export-heading">
        <h2 id="export-heading">Daten exportieren</h2>
        <p>
          Du erhältst eine JSON-Datei mit deinem Profil, deinen Watchlists, gesehenen Episoden,
          Freundschaften, Benachrichtigungen und Einstellungen. Passwort und Sitzungen sind nicht
          enthalten.
        </p>
        <a className="btn btn-secondary" href={EXPORT_HREF} download>
          Daten herunterladen
        </a>
      </section>

      <section className={`${styles.section} ${styles.danger}`} aria-labelledby="delete-heading">
        <h2 id="delete-heading">Konto löschen</h2>
        <p>
          Dein Konto, deine Watchlists, dein Fortschritt, deine Freundschaften und
          Benachrichtigungen werden sofort und endgültig gelöscht. Das lässt sich nicht rückgängig
          machen. Lade deine Daten vorher herunter, wenn du sie behalten willst.
        </p>
        <DeleteAccountForm />
      </section>
    </>
  );
}
