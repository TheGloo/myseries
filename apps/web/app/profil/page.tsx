import type { Metadata } from "next";
import { redirect } from "next/navigation";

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
    <main>
      <h1>{user.displayName}</h1>
      <dl className="facts">
        <dt>Benutzername</dt>
        <dd>@{user.username}</dd>
        <dt>E-Mail</dt>
        <dd>{user.email}</dd>
      </dl>
    </main>
  );
}
