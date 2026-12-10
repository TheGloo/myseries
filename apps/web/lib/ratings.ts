/**
 * Bewertungen: 1 bis 5 ganze Sterne pro Titel (GET/PUT/DELETE /titles/:id/rating). Andere sehen
 * sie wie die Watchlists (Titelseite, Profil, freigegebene Listen).
 */

import type { AuthRequestError } from "@/lib/auth";
import { requestApi } from "@/lib/auth-client";
import type { TitleType } from "@/lib/api";

export const MAX_STARS = 5;

export interface Rating {
  stars: number;
  ratedAt: string;
}

export interface RatingState {
  rating: Rating | null;
  /** Der Titel ist gesehen bzw. läuft (oder schon bewertet) und lässt sich bewerten. */
  canRate: boolean;
}

export interface RatedTitle extends Rating {
  title: {
    id: string;
    type: TitleType;
    name: string;
    posterPath: string | null;
    releaseDate: string | null;
  };
}

export interface UserRatings {
  total: number;
  average: number | null;
  ratings: RatedTitle[];
}

/** Gültige Sternzahl (ganze Zahl 1–5), sonst `null`. */
export function readStars(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_STARS
    ? value
    : null;
}

/** «4 von 5 Sternen» bzw. «1 von 5 Sternen». */
export function starsLabel(stars: number): string {
  return `${stars} von ${MAX_STARS} Sternen`;
}

/** Durchschnitt mit einer Nachkommastelle (de-CH), z. B. «3.5». */
export function formatAverage(value: number): string {
  return value.toLocaleString("de-CH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function ratingUrl(titleId: string): string {
  return `/api/titles/${encodeURIComponent(titleId)}/rating`;
}

function readRating(value: unknown): Rating | null {
  const data = value as Partial<Rating> | null | undefined;
  const stars = readStars(data?.stars);
  return stars === null ? null : { stars, ratedAt: String(data?.ratedAt ?? "") };
}

export async function fetchRating(titleId: string) {
  const result = await requestApi<Partial<RatingState> | null>("GET", ratingUrl(titleId));
  if (!result.ok) {
    return result;
  }
  const rating = readRating(result.data?.rating);
  return {
    ok: true as const,
    data: {
      rating,
      canRate: result.data?.canRate === true || rating !== null,
    } satisfies RatingState,
  };
}

/** Speichert die Sterne oder entfernt die Bewertung (`null`). */
export async function saveRating(titleId: string, stars: number | null) {
  if (stars === null) {
    const result = await requestApi<undefined>("DELETE", ratingUrl(titleId));
    return result.ok ? { ok: true as const, data: null } : result;
  }
  const result = await requestApi<{ rating?: unknown } | null>("PUT", ratingUrl(titleId), {
    stars,
  });
  return result.ok ? { ok: true as const, data: readRating(result.data?.rating) } : result;
}

export async function fetchUserRatings(username: string) {
  const result = await requestApi<Partial<UserRatings> | null>(
    "GET",
    `/api/users/${encodeURIComponent(username)}/ratings`,
  );
  if (!result.ok) {
    return result;
  }
  const raw = Array.isArray(result.data?.ratings) ? result.data.ratings : [];
  const ratings = (raw as Partial<RatedTitle>[]).flatMap((entry) => {
    const stars = readStars(entry?.stars);
    return stars !== null && entry.title && typeof entry.title.id === "string"
      ? [{ ...(entry as RatedTitle), stars }]
      : [];
  });
  const average = result.data?.average;
  return {
    ok: true as const,
    data: {
      total: typeof result.data?.total === "number" ? result.data.total : ratings.length,
      average: typeof average === "number" && Number.isFinite(average) ? average : null,
      ratings,
    } satisfies UserRatings,
  };
}

export function ratingErrorMessage(error: AuthRequestError): string {
  switch (error.status) {
    case 0:
      return "Der Server ist nicht erreichbar. Bitte prüfe deine Verbindung und versuche es erneut.";
    case 401:
      return "Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.";
    case 409:
      return "Bewerten kannst du nur, was du gesehen hast oder gerade schaust.";
    case 429:
      return "Zu viele Anfragen. Bitte warte einen Moment und versuche es erneut.";
    default:
      return "Die Bewertung konnte nicht gespeichert werden. Bitte versuche es später erneut.";
  }
}
