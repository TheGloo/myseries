import type { TitleType } from "./api";

const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p";

export type TmdbImageSize = "w92" | "w185" | "w342" | "w500" | "w780" | "w1280" | "original";

/** Baut die Bild-URL auf image.tmdb.org; `null`, wenn kein Bild vorhanden ist. */
export function tmdbImageUrl(path: string | null, size: TmdbImageSize): string | null {
  if (!path) {
    return null;
  }
  return `${TMDB_IMAGE_BASE}/${size}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Jahr aus einem ISO-Datum (`YYYY-MM-DD`). */
export function releaseYear(date: string | null): string | null {
  return date && /^\d{4}/.test(date) ? date.slice(0, 4) : null;
}

const dateFormat = new Intl.DateTimeFormat("de-CH", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** Formatiert ein ISO-Datum (`YYYY-MM-DD`) als Schweizer Datum, z. B. «31. März 1999». */
export function formatDate(date: string | null): string | null {
  if (!date) {
    return null;
  }
  const parsed = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? null : dateFormat.format(parsed);
}

/** Laufzeit in Minuten als «2 Std. 16 Min.» bzw. «45 Min.». */
export function formatRuntime(minutes: number | null): string | null {
  if (minutes === null || minutes <= 0) {
    return null;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return `${rest} Min.`;
  }
  return rest === 0 ? `${hours} Std.` : `${hours} Std. ${rest} Min.`;
}

const STATUS_LABELS: Record<string, string> = {
  Rumored: "Gerücht",
  Planned: "Geplant",
  "In Production": "In Produktion",
  "Post Production": "Postproduktion",
  Released: "Veröffentlicht",
  Canceled: "Abgesetzt",
  Cancelled: "Abgesetzt",
  "Returning Series": "Wird fortgesetzt",
  Ended: "Beendet",
  Pilot: "Pilot",
};

/** Übersetzt den TMDB-Status; unbekannte Werte werden unverändert angezeigt. */
export function formatStatus(status: string | null): string | null {
  if (!status) {
    return null;
  }
  return STATUS_LABELS[status] ?? status;
}

export function typeLabel(type: TitleType): string {
  return type === "movie" ? "Film" : "Serie";
}

/** Titel der Meldung, wenn die Suche das Rate-Limit der API erreicht hat. */
export const SEARCH_RATE_LIMIT_TITLE = "Zu viele Suchanfragen.";

/** Hinweis zur Rate-Limit-Meldung; mit Wartezeit, wenn die API sie über `Retry-After` liefert. */
export function rateLimitRetryText(retryAfterSeconds: number | null): string {
  if (retryAfterSeconds !== null && retryAfterSeconds > 0) {
    return retryAfterSeconds === 1
      ? "Bitte versuche es in etwa einer Sekunde erneut."
      : `Bitte versuche es in etwa ${retryAfterSeconds} Sekunden erneut.`;
  }
  return "Bitte warte einen Moment und versuche es erneut.";
}
