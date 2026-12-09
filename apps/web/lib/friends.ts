import type { AuthRequestError } from "@/lib/auth";
import { requestApi } from "@/lib/auth-client";

/** Öffentliche Felder eines anderen Users (nie E-Mail). */
export interface FriendUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface Friend extends FriendUser {
  since: string;
}

export interface FriendRequest {
  id: string;
  user: FriendUser;
  createdAt: string;
}

/** Beziehung des angemeldeten Users zu einem Suchtreffer. */
export type Relation = "none" | "friends" | "outgoing" | "incoming";

export interface SearchUser extends FriendUser {
  relation: Relation;
}

/** Mindestlänge des Suchbegriffs (wie in der API). */
export const SEARCH_MIN_LENGTH = 2;
/** Höchstlänge des Suchbegriffs (wie in der API). */
export const SEARCH_MAX_LENGTH = 32;
/** Entprellung der Suche in Millisekunden. */
export const SEARCH_DEBOUNCE_MS = 300;

export function fetchFriends() {
  return requestApi<{ friends: Friend[] }>("GET", "/api/friends");
}

export function fetchFriendRequests() {
  return requestApi<{ incoming: FriendRequest[]; outgoing: FriendRequest[] }>(
    "GET",
    "/api/friends/requests",
  );
}

export function sendFriendRequest(username: string) {
  return requestApi<{ request: unknown }>("POST", "/api/friends/requests", { username });
}

export function acceptFriendRequest(id: string) {
  return requestApi<{ request: unknown }>(
    "POST",
    `/api/friends/requests/${encodeURIComponent(id)}/accept`,
    {},
  );
}

export function declineFriendRequest(id: string) {
  return requestApi<{ request: unknown }>(
    "POST",
    `/api/friends/requests/${encodeURIComponent(id)}/decline`,
    {},
  );
}

export function withdrawFriendRequest(id: string) {
  return requestApi<undefined>("DELETE", `/api/friends/requests/${encodeURIComponent(id)}`);
}

export function removeFriend(userId: string) {
  return requestApi<undefined>("DELETE", `/api/friends/${encodeURIComponent(userId)}`);
}

export function searchUsers(query: string) {
  return requestApi<{ users: SearchUser[] }>(
    "GET",
    `/api/users/search?q=${encodeURIComponent(query)}`,
  );
}

/** Übersetzt Fehler der Freunde-API in deutsche Meldungen. */
export function friendsErrorMessage(error: AuthRequestError): string {
  switch (error.status) {
    case 0:
      return "Der Server ist nicht erreichbar. Bitte prüfe deine Verbindung und versuche es erneut.";
    case 400:
      if (error.code === "CANNOT_REQUEST_SELF") {
        return "Du kannst dir nicht selbst eine Anfrage senden.";
      }
      return "Die Anfrage ist ungültig. Bitte prüfe deine Eingabe.";
    case 401:
      return "Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.";
    case 403:
      return "Diese Aktion ist nicht erlaubt.";
    case 404:
      if (error.code === "USER_NOT_FOUND") {
        return "Dieser Benutzer wurde nicht gefunden.";
      }
      if (error.code === "FRIEND_NOT_FOUND") {
        return "Diese Freundschaft besteht nicht mehr.";
      }
      return "Diese Anfrage existiert nicht mehr.";
    case 409:
      return "Mit diesem Benutzer besteht bereits eine Freundschaft oder eine offene Anfrage, oder deine letzte Anfrage wurde vor Kurzem abgelehnt.";
    case 429:
      if (error.code === "TOO_MANY_PENDING_REQUESTS") {
        return "Du hast zu viele offene Anfragen. Warte, bis einige beantwortet sind.";
      }
      return "Zu viele Versuche. Bitte warte einen Moment und versuche es später erneut.";
    default:
      return "Etwas ist schiefgelaufen. Bitte versuche es später erneut.";
  }
}
