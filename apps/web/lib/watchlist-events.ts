/**
 * Browser-Ereignis «Watchlist-Eintrag oder gesehene Episoden eines Titels haben sich geändert»
 * (z. B. «Zur Watchlist» oder eine abgehakte Episode auf der Titelseite). Andere Bereiche
 * derselben Seite, etwa «Deine Bewertung», laden daraufhin ihren Zustand neu.
 */
const WATCHLIST_CHANGED_EVENT = "myseries:watchlist-changed";

interface WatchlistChangedDetail {
  titlePublicId: string;
}

export function notifyWatchlistChanged(titlePublicId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent<WatchlistChangedDetail>(WATCHLIST_CHANGED_EVENT, { detail: { titlePublicId } }),
  );
}

/** Ruft `listener` bei Änderungen an `titlePublicId` auf; liefert die Abmeldung. */
export function onWatchlistChanged(titlePublicId: string, listener: () => void): () => void {
  function handle(event: Event) {
    const detail = (event as CustomEvent<WatchlistChangedDetail>).detail;
    if (detail?.titlePublicId === titlePublicId) {
      listener();
    }
  }
  window.addEventListener(WATCHLIST_CHANGED_EVENT, handle);
  return () => window.removeEventListener(WATCHLIST_CHANGED_EVENT, handle);
}
