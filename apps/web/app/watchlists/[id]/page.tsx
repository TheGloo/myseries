import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { WatchlistDetail } from "@/components/WatchlistDetail";
import { loginUrlFor } from "@/lib/auth";
import { parseStatusFilter, watchlistHref } from "@/lib/watchlists";
import { getWatchlist, getWatchlists } from "@/lib/watchlists-server";

import styles from "./page.module.css";

export const metadata: Metadata = { title: "Watchlist – MySeries" };

interface WatchlistRouteProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string | string[] }>;
}

/** Einträge einer eigenen Liste mit Filter über `?status=planned|watching|watched` (geschützt). */
export default async function WatchlistRoute({ params, searchParams }: WatchlistRouteProps) {
  const { id } = await params;
  const filter = parseStatusFilter((await searchParams).status);
  const [detail, lists] = await Promise.all([getWatchlist(id), getWatchlists()]);

  if (detail === null || lists === null) {
    // Cookie vorhanden, aber Session ungültig oder abgelaufen.
    redirect(loginUrlFor(watchlistHref(id, filter)));
  }
  if (detail === "not-found") {
    notFound();
  }

  return (
    <main>
      <p className={styles.back}>
        <Link href="/watchlists">Alle Watchlists</Link>
      </p>
      {detail ? (
        <>
          <h1 className={styles.heading}>
            {detail.watchlist.name}
            {detail.watchlist.isDefault ? (
              <>
                {" "}
                <span className="badge">Standard</span>
              </>
            ) : null}
          </h1>
          <WatchlistDetail
            key={`${detail.watchlist.id}-${filter}`}
            watchlist={detail.watchlist}
            items={detail.items}
            lists={lists ?? []}
            filter={filter}
          />
        </>
      ) : (
        <>
          <h1>Watchlist nicht verfügbar</h1>
          <p role="alert" className="error">
            Die Liste konnte gerade nicht geladen werden. Bitte versuche es später erneut.
          </p>
        </>
      )}
    </main>
  );
}
