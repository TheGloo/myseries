import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ChangePasswordForm } from "@/components/ChangePasswordForm";
import { ProfileForm } from "@/components/ProfileForm";
import { loginUrlFor } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Profil – MySeries" };

/** Eigenes Profil (geschützt: der Proxy leitet ohne Session-Cookie auf /login um). */
export default async function ProfilePage() {
  const user = await getCurrentUser();
  if (!user) {
    // Cookie vorhanden, aber Session ungültig oder abgelaufen.
    redirect(loginUrlFor("/profil"));
  }

  return (
    <main className="auth-page">
      <h1>{user.displayName}</h1>
      <dl className="facts">
        <dt>Benutzername</dt>
        <dd>@{user.username}</dd>
        <dt>E-Mail</dt>
        <dd>{user.email}</dd>
      </dl>

      <section aria-labelledby="profil-bearbeiten">
        <h2 id="profil-bearbeiten">Profil bearbeiten</h2>
        <ProfileForm user={user} />
      </section>

      <section aria-labelledby="passwort-aendern">
        <h2 id="passwort-aendern">Passwort ändern</h2>
        <ChangePasswordForm />
      </section>

      <section aria-labelledby="privatsphaere">
        <h2 id="privatsphaere">Privatsphäre</h2>
        <p>
          <Link href="/einstellungen/privatsphaere">Privatsphäre-Einstellungen öffnen</Link>: wer
          dein Profil, deine Watchlists und deine Statistiken sehen kann.
        </p>
      </section>

      <section aria-labelledby="benachrichtigungen">
        <h2 id="benachrichtigungen">Benachrichtigungen</h2>
        <p>
          <Link href="/einstellungen/benachrichtigungen">Benachrichtigungen einstellen</Link>: bei
          welchen Neuigkeiten zu deinen Watchlist-Titeln du benachrichtigt wirst.
        </p>
      </section>
    </main>
  );
}
