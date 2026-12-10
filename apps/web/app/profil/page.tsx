import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ChangePasswordForm } from "@/components/ChangePasswordForm";
import { AvatarUpload } from "@/components/AvatarUpload";
import { FavoriteSeriesPicker } from "@/components/FavoriteSeriesPicker";
import { NowWatchingPicker } from "@/components/NowWatchingPicker";
import { ProfileForm } from "@/components/ProfileForm";
import { loginUrlFor } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";

import styles from "./page.module.css";

export const metadata: Metadata = { title: "Profil – MySeries" };

/**
 * Eigenes Profil (geschützt: der Proxy leitet ohne Session-Cookie auf /login um).
 * Rahmen und Unternavigation (Profil, Benachrichtigungen, Privatsphäre) liefert das
 * Einstellungs-Layout (app/profil/layout.tsx).
 */
export default async function ProfilePage() {
  const user = await getCurrentUser();
  if (!user) {
    // Cookie vorhanden, aber Session ungültig oder abgelaufen.
    redirect(loginUrlFor("/profil"));
  }

  return (
    <>
      <h1>{user.displayName}</h1>
      <dl className={styles.facts}>
        <div>
          <dt>Benutzername</dt>
          <dd>@{user.username}</dd>
        </div>
        <div>
          <dt>E-Mail</dt>
          <dd>{user.email}</dd>
        </div>
      </dl>

      <section aria-labelledby="profilbild" className={styles.section}>
        <h2 id="profilbild">Profilbild</h2>
        <AvatarUpload user={user} />
      </section>

      <section aria-labelledby="schaue-ich-gerade" className={styles.section}>
        <h2 id="schaue-ich-gerade">Schaue ich gerade</h2>
        <NowWatchingPicker />
      </section>

      <section aria-labelledby="lieblingsserie" className={styles.section}>
        <h2 id="lieblingsserie">Lieblingsserie</h2>
        <FavoriteSeriesPicker />
      </section>

      <section aria-labelledby="profil-bearbeiten" className={styles.section}>
        <h2 id="profil-bearbeiten">Profil bearbeiten</h2>
        <ProfileForm user={user} />
      </section>

      <section aria-labelledby="passwort-aendern" className={styles.section}>
        <h2 id="passwort-aendern">Passwort ändern</h2>
        <ChangePasswordForm />
      </section>
    </>
  );
}
