/**
 * Watchlist-Aufrufe aus dem Browser über den Proxy `/api/...` (Session-Cookie wird mitgesendet).
 */

import { requestApi } from "@/lib/auth-client";
import type { Watchlist, WatchlistItem, WatchlistMembership, WatchStatus } from "@/lib/watchlists";

function listUrl(id: string): string {
  return `/api/watchlists/${encodeURIComponent(id)}`;
}

function itemUrl(listId: string, itemId: string): string {
  return `${listUrl(listId)}/items/${encodeURIComponent(itemId)}`;
}

export function fetchWatchlists() {
  return requestApi<{ watchlists: Watchlist[] }>("GET", "/api/watchlists");
}

export function createWatchlist(name: string) {
  return requestApi<{ watchlist: Watchlist }>("POST", "/api/watchlists", { name: name.trim() });
}

export function renameWatchlist(id: string, name: string) {
  return requestApi<{ watchlist: Watchlist }>("PATCH", listUrl(id), { name: name.trim() });
}

export function deleteWatchlist(id: string) {
  return requestApi<undefined>("DELETE", listUrl(id));
}

export function addWatchlistItem(listId: string, titleId: string, status: WatchStatus) {
  return requestApi<{ item: WatchlistItem }>("POST", `${listUrl(listId)}/items`, {
    titleId,
    status,
  });
}

export function updateWatchlistItem(
  listId: string,
  itemId: string,
  change: { status?: WatchStatus; watchlistId?: string },
) {
  return requestApi<{ item: WatchlistItem }>("PATCH", itemUrl(listId, itemId), change);
}

/** Schaureihenfolge von «Geplant» speichern: alle geplanten Einträge der Liste, erster zuerst. */
export function savePlannedOrder(listId: string, itemIds: string[]) {
  return requestApi<{ items: WatchlistItem[] }>("PUT", `${listUrl(listId)}/planned-order`, {
    itemIds,
  });
}

export function removeWatchlistItem(listId: string, itemId: string) {
  return requestApi<undefined>("DELETE", itemUrl(listId, itemId));
}

export function fetchMemberships(titleId: string) {
  return requestApi<{ titleId: string; memberships: WatchlistMembership[] }>(
    "GET",
    `/api/titles/${encodeURIComponent(titleId)}/watchlist-membership`,
  );
}
