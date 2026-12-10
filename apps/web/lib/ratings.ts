/**
 * Bewertungen: 1 bis 10 Punkte pro Titel (GET/PUT/DELETE /titles/:id/rating). Andere sehen
 * sie wie die Watchlists (Titelseite, Profil, freigegebene Listen).
 */

import type { AuthRequestError } from "@/lib/auth";
import { requestApi } from "@/lib/auth-client";
import type { TitleType } from "@/lib/api";

export const MAX_SCORE = 10;

export interface Rating {
  score: number;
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

/** Gültige Punktzahl (ganze Zahl 1–10), sonst `null`. */
export function readScore(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_SCORE
    ? value
    : null;
}

/** «8 von 10 Punkten» bzw. «1 von 10 Punkten». */
export function scoreLabel(score: number): string {
  return `${score} von ${MAX_SCORE} Punkten`;
}

/** Kurzes Urteil zu einer Punktzahl, z. B. «Sehr gut» für 8. */
export const SCORE_HINTS: Record<number, string> = {
  1: "Furchtbar",
  2: "Schlecht",
  3: "Schwach",
  4: "Mässig",
  5: "Geht so",
  6: "Ganz okay",
  7: "Gut",
  8: "Sehr gut",
  9: "Hervorragend",
  10: "Meisterwerk",
};

/** Durchschnitt mit einer Nachkommastelle (de-CH), z. B. «3.5». */
export function formatAverage(value: number): string {
  return value.toLocaleString("de-CH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function ratingUrl(titleId: string): string {
  return `/api/titles/${encodeURIComponent(titleId)}/rating`;
}

function readRating(value: unknown): Rating | null {
  const data = value as Partial<Rating> | null | undefined;
  const score = readScore(data?.score);
  return score === null ? null : { score, ratedAt: String(data?.ratedAt ?? "") };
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

/** Speichert die Punkte oder entfernt die Bewertung (`null`). */
export async function saveRating(titleId: string, score: number | null) {
  if (score === null) {
    const result = await requestApi<undefined>("DELETE", ratingUrl(titleId));
    return result.ok ? { ok: true as const, data: null } : result;
  }
  const result = await requestApi<{ rating?: unknown } | null>("PUT", ratingUrl(titleId), {
    score,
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
    const score = readScore(entry?.score);
    return score !== null && entry.title && typeof entry.title.id === "string"
      ? [{ ...(entry as RatedTitle), score }]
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
