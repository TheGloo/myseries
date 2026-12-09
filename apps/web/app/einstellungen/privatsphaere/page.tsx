import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { PrivacyForm } from "@/components/PrivacyForm";
import { loginUrlFor } from "@/lib/auth";
import { getPrivacySettings } from "@/lib/privacy-server";

export const metadata: Metadata = { title: "Privatsphäre – MySeries" };

/** Privatsphäre-Einstellungen (geschützt: der Proxy leitet ohne Session-Cookie auf /login um). */
export default async function PrivacySettingsPage() {
  const privacy = await getPrivacySettings();
  if (privacy === null) {
    // Cookie vorhanden, aber Session ungültig oder abgelaufen.
    redirect(loginUrlFor("/einstellungen/privatsphaere"));
  }

  return (
    <main className="auth-page">
      <h1>Privatsphäre</h1>
      <p>Lege fest, wer dein Profil, deine Watchlists und deine Statistiken sehen kann.</p>
      {privacy ? (
        <PrivacyForm initial={privacy} />
      ) : (
        <p role="alert" className="error">
          Die Einstellungen konnten nicht geladen werden. Bitte versuche es später erneut.
        </p>
      )}
      <p>
        <Link href="/profil">Zurück zum Profil</Link>
      </p>
    </main>
  );
}
