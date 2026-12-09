import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { WatchlistOverview } from "@/components/WatchlistOverview";
import { loginUrlFor } from "@/lib/auth";
import { getWatchlists } from "@/lib/watchlists-server";

export const metadata: Metadata = { title: "Watchlists – MySeries" };

/** Übersicht der eigenen Watchlists (geschützt: der Proxy leitet ohne Session-Cookie auf /login um). */
export default async function WatchlistsPage() {
  const lists = await getWatchlists();
  if (lists === null) {
    // Cookie vorhanden, aber Session ungültig oder abgelaufen.
    redirect(loginUrlFor("/watchlists"));
  }

  return (
    <main>
      <h1>Watchlists</h1>
      {lists ? (
        <WatchlistOverview initial={lists} />
      ) : (
        <p role="alert" className="error">
          Deine Watchlists konnten nicht geladen werden. Bitte versuche es später erneut.
        </p>
      )}
    </main>
  );
}
