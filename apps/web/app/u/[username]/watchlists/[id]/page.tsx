import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { SharedWatchlist } from "@/components/SharedWatchlist";
import { getCurrentUser } from "@/lib/session";
import { parseStatusFilter, watchlistHref } from "@/lib/watchlists";

interface SharedWatchlistRouteProps {
  params: Promise<{ username: string; id: string }>;
  searchParams: Promise<{ status?: string | string[] }>;
}

/** Pfadsegment dekodieren; ungültige Kodierung bleibt unverändert (die API liefert dann 404). */
function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function generateMetadata({ params }: SharedWatchlistRouteProps): Promise<Metadata> {
  const { username } = await params;
  return { title: `Watchlist von @${decodeSegment(username)} – MySeries` };
}

/**
 * Read-only Listendetail einer freigegebenen Watchlist (nicht in PROTECTED_PATHS). Die Freigabe
 * prüft die API; ohne Freigabe kommt 404. Wer die eigene Liste öffnet, landet in /watchlists/:id.
 */
export default async function SharedWatchlistRoute({
  params,
  searchParams,
}: SharedWatchlistRouteProps) {
  const { username, id } = await params;
  const filter = parseStatusFilter((await searchParams).status);
  const owner = decodeSegment(username);
  const listId = decodeSegment(id);
  const user = await getCurrentUser();

  if (user && user.username.toLowerCase() === owner.trim().toLowerCase()) {
    redirect(watchlistHref(listId, filter));
  }

  return (
    <main className="profile-page">
      <SharedWatchlist
        key={`${owner}-${listId}-${filter}`}
        username={owner}
        id={listId}
        filter={filter}
      />
    </main>
  );
}
