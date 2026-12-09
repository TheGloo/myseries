import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { FriendsManager } from "@/components/FriendsManager";
import { loginUrlFor } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Freunde – MySeries" };

/** Freundesseite (geschützt: der Proxy leitet ohne Session-Cookie auf /login um). */
export default async function FriendsPage() {
  const user = await getCurrentUser();
  if (!user) {
    // Cookie vorhanden, aber Session ungültig oder abgelaufen.
    redirect(loginUrlFor("/freunde"));
  }

  return (
    <main className="friends-page">
      <h1>Freunde</h1>
      <FriendsManager />
    </main>
  );
}
