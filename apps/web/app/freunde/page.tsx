import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { FriendsActivity } from "@/components/FriendsActivity";
import { FriendsManager } from "@/components/FriendsManager";
import { FriendsWatching } from "@/components/FriendsWatching";
import { loginUrlFor } from "@/lib/auth";
import { getCurrentUser } from "@/lib/session";

import styles from "./page.module.css";

export const metadata: Metadata = { title: "Freunde – MySeries" };

/** Freundesseite (geschützt: der Proxy leitet ohne Session-Cookie auf /login um). */
export default async function FriendsPage() {
  const user = await getCurrentUser();
  if (!user) {
    // Cookie vorhanden, aber Session ungültig oder abgelaufen.
    redirect(loginUrlFor("/freunde"));
  }

  return (
    <main className={styles.page}>
      <h1 className={styles.title}>Freunde</h1>
      <FriendsWatching />
      <FriendsActivity />
      <FriendsManager />
    </main>
  );
}
