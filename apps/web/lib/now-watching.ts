/**
 * «Schaue ich gerade»: die Serie, die ein User als aktuell geschaut festgelegt hat
 * (GET/PUT/DELETE /me/now-watching, im Profil unter `nowWatching`).
 */

import type { AuthRequestError } from "@/lib/auth";
import { requestApi } from "@/lib/auth-client";
import { readScore } from "@/lib/ratings";
import type { UpNextEpisode } from "@/lib/up-next";
import type { WatchStatus } from "@/lib/watchlists";

export interface NowWatching {
  title: { id: string; name: string; posterPath: string | null; backdropPath: string | null };
  /** Nächste ausgestrahlte, noch nicht gesehene Episode. */
  nextEpisode: UpNextEpisode | null;
  /** Nur ohne `nextEpisode`: nächste angekündigte Episode mit Termin. */
  upcomingEpisode: UpNextEpisode | null;
  watchedCount: number;
  airedCount: number;
  /** Zeitpunkt der Auswahl (ISO). */
  since: string;
}

export interface NowWatchingCandidate {
  id: string;
  name: string;
  posterPath: string | null;
}

export interface NowWatchingState {
  nowWatching: NowWatching | null;
  candidates: NowWatchingCandidate[];
}

const URL = "/api/me/now-watching";

/** Prüft die Form grob, damit eine unerwartete Antwort nicht die Seite sprengt. */
export function readNowWatching(value: unknown): NowWatching | null {
  const data = value as Partial<NowWatching> | null | undefined;
  if (!data || typeof data !== "object" || !data.title || typeof data.title.id !== "string") {
    return null;
  }
  const count = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);
  return {
    title: data.title,
    nextEpisode: data.nextEpisode ?? null,
    upcomingEpisode: data.upcomingEpisode ?? null,
    watchedCount: count(data.watchedCount),
    airedCount: count(data.airedCount),
    since: typeof data.since === "string" ? data.since : "",
  };
}

export async function fetchNowWatching() {
  const result = await requestApi<Partial<NowWatchingState> | null>("GET", URL);
  if (!result.ok) {
    return result;
  }
  return {
    ok: true as const,
    data: {
      nowWatching: readNowWatching(result.data?.nowWatching),
      candidates: Array.isArray(result.data?.candidates) ? result.data.candidates : [],
    } satisfies NowWatchingState,
  };
}

/** Legt die Serie fest (`titleId` wie `tv-1399`) oder entfernt die Auswahl (`null`). */
export async function saveNowWatching(titleId: string | null) {
  if (titleId === null) {
    return requestApi<undefined>("DELETE", URL);
  }
  return requestApi<{ nowWatching?: unknown }>("PUT", URL, { titleId });
}

export function nowWatchingErrorMessage(error: AuthRequestError): string {
  switch (error.status) {
    case 0:
      return "Der Server ist nicht erreichbar. Bitte prüfe deine Verbindung und versuche es erneut.";
    case 401:
      return "Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.";
    case 404:
      return "Die Serie steht in keiner deiner Watchlists mehr. Bitte lade die Seite neu.";
    case 429:
      return "Zu viele Anfragen. Bitte warte einen Moment und versuche es erneut.";
    default:
      return "Die Auswahl konnte nicht gespeichert werden. Bitte versuche es später erneut.";
  }
}

/** Eintrag von GET /friends/now-watching. */
export interface FriendNowWatching {
  user: { id: string; username: string; displayName: string; avatarUrl: string | null };
  nowWatching: NowWatching;
}

/** Lädt «Freunde schauen gerade» und verwirft Einträge mit unerwarteter Form. */
export async function fetchFriendsNowWatching() {
  const result = await requestApi<{ friends?: unknown } | null>("GET", "/api/friends/now-watching");
  if (!result.ok) {
    return result;
  }
  const raw = Array.isArray(result.data?.friends) ? result.data.friends : [];
  const friends: FriendNowWatching[] = [];
  for (const entry of raw as Partial<FriendNowWatching>[]) {
    const nowWatching = readNowWatching(entry?.nowWatching);
    if (entry?.user && typeof entry.user.username === "string" && nowWatching) {
      friends.push({ user: entry.user, nowWatching });
    }
  }
  return { ok: true as const, data: friends };
}

/** Eintrag von GET /titles/:id/friends («Freunde schauen das auch»). */
export interface TitleFriend {
  user: { id: string; username: string; displayName: string; avatarUrl: string | null };
  status: WatchStatus;
  isNowWatching: boolean;
  /** Nur Serien mit Stats-Freigabe, sonst `null`. */
  watchedEpisodes: number | null;
  /** Bewertung des Freundes (1–10 Punkte), sonst `null`. */
  score: number | null;
}

const STATUSES: readonly WatchStatus[] = ["PLANNED", "WATCHING", "WATCHED"];

export async function fetchTitleFriends(titleId: string) {
  const result = await requestApi<{ friends?: unknown } | null>(
    "GET",
    `/api/titles/${encodeURIComponent(titleId)}/friends`,
  );
  if (!result.ok) {
    return result;
  }
  const raw = Array.isArray(result.data?.friends) ? result.data.friends : [];
  const friends = (raw as Partial<TitleFriend>[])
    .filter(
      (entry): entry is TitleFriend =>
        typeof entry?.user?.username === "string" && STATUSES.includes(entry.status as WatchStatus),
    )
    .map((entry) => ({ ...entry, score: readScore(entry.score) }));
  return { ok: true as const, data: friends };
}
