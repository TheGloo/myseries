import { cookies } from "next/headers";

import { apiBaseUrl } from "@/lib/api";
import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { serverClientIpHeaders } from "@/lib/client-ip-headers";
import type { Watchlist, WatchlistItem } from "@/lib/watchlists";

/**
 * Ergebnis eines serverseitigen Watchlist-Aufrufs:
 * - Daten bei Erfolg,
 * - `null` ohne Cookie oder bei ungültiger Session (401),
 * - `"not-found"` bei 404 (fremde oder nicht vorhandene Liste),
 * - `undefined`, wenn die API nicht erreichbar ist oder unerwartet antwortet.
 */
export type ServerResult<T> = T | null | "not-found" | undefined;

/** GET auf die API mit dem Session-Cookie des aktuellen Requests (siehe `ServerResult`). */
export async function getWithSession<T>(path: string): Promise<ServerResult<T>> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }
  const ipHeaders = await serverClientIpHeaders();
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}${path}`, {
      headers: {
        ...ipHeaders,
        accept: "application/json",
        cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      },
      cache: "no-store",
    });
  } catch {
    return undefined;
  }
  if (response.status === 401) {
    return null;
  }
  if (response.status === 404 || response.status === 400) {
    return "not-found";
  }
  if (!response.ok) {
    return undefined;
  }
  try {
    return (await response.json()) as T;
  } catch {
    return undefined;
  }
}

/** GET /watchlists des eingeloggten Users. */
export async function getWatchlists(): Promise<Watchlist[] | null | undefined> {
  const result = await getWithSession<{ watchlists?: Watchlist[] }>("/watchlists");
  if (result === null) {
    return null;
  }
  if (result === undefined || result === "not-found") {
    return undefined;
  }
  return Array.isArray(result.watchlists) ? result.watchlists : undefined;
}

/** GET /watchlists/:id mit allen Einträgen (gefiltert wird in der Oberfläche). */
export async function getWatchlist(
  id: string,
): Promise<ServerResult<{ watchlist: Watchlist; items: WatchlistItem[] }>> {
  const result = await getWithSession<{ watchlist?: Watchlist; items?: WatchlistItem[] }>(
    `/watchlists/${encodeURIComponent(id)}`,
  );
  if (result === null || result === undefined || result === "not-found") {
    return result;
  }
  if (!result.watchlist || !Array.isArray(result.items)) {
    return undefined;
  }
  return { watchlist: result.watchlist, items: result.items };
}
