/**
 * Lieblingsserie im Profil (GET/PUT/DELETE /me/favorite-series, im Profil unter
 * `favoriteSeries`).
 */

import type { AuthRequestError } from "@/lib/auth";
import { requestApi } from "@/lib/auth-client";

export interface FavoriteSeries {
  id: string;
  name: string;
  posterPath: string | null;
  backdropPath: string | null;
  genres: string[];
  year: number | null;
  /** Eigene Bewertung 1–10 oder `null` (fremde Profile nur mit Watchlist-Freigabe). */
  score: number | null;
}

export interface FavoriteCandidate {
  id: string;
  name: string;
  posterPath: string | null;
  score: number | null;
}

export interface FavoriteState {
  favorite: FavoriteSeries | null;
  candidates: FavoriteCandidate[];
}

const URL = "/api/me/favorite-series";

function score(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10
    ? value
    : null;
}

/** Prüft die Form grob, damit eine unerwartete Antwort nicht die Seite sprengt. */
export function readFavorite(value: unknown): FavoriteSeries | null {
  const data = value as Partial<FavoriteSeries> | null | undefined;
  if (!data || typeof data.id !== "string" || typeof data.name !== "string") {
    return null;
  }
  return {
    id: data.id,
    name: data.name,
    posterPath: data.posterPath ?? null,
    backdropPath: data.backdropPath ?? null,
    genres: Array.isArray(data.genres) ? data.genres.filter((g) => typeof g === "string") : [],
    year: typeof data.year === "number" ? data.year : null,
    score: score(data.score),
  };
}

export async function fetchFavorite() {
  const result = await requestApi<Partial<FavoriteState> | null>("GET", URL);
  if (!result.ok) {
    return result;
  }
  const candidates = Array.isArray(result.data?.candidates) ? result.data.candidates : [];
  return {
    ok: true as const,
    data: {
      favorite: readFavorite(result.data?.favorite),
      candidates: candidates
        .filter((entry) => typeof entry?.id === "string" && typeof entry.name === "string")
        .map((entry) => ({ ...entry, score: score(entry.score) })),
    } satisfies FavoriteState,
  };
}

/** Legt die Lieblingsserie fest (`titleId` wie `tv-1396`) oder entfernt sie (`null`). */
export async function saveFavorite(titleId: string | null) {
  if (titleId === null) {
    return requestApi<undefined>("DELETE", URL);
  }
  return requestApi<{ favorite?: unknown }>("PUT", URL, { titleId });
}

export function favoriteErrorMessage(error: AuthRequestError): string {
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
      return "Die Lieblingsserie konnte nicht gespeichert werden. Bitte versuche es später erneut.";
  }
}
