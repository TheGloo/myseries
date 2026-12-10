/**
 * Watchlists: Typen, Status-Beschriftungen und Fehlermeldungen (ohne Server-only-Importe).
 * Formate entsprechen den Watchlist-Routen der API (apps/api/src/watchlists/routes.ts).
 */

import type { AuthRequestError } from "@/lib/auth";
import type { TitleType } from "@/lib/api";

export type WatchStatus = "PLANNED" | "WATCHING" | "WATCHED";

/** Höchstlänge eines Listennamens (identisch mit WATCHLIST_NAME_MAX_LENGTH der API). */
export const WATCHLIST_NAME_MAX_LENGTH = 60;

export interface Watchlist {
  id: string;
  name: string;
  isDefault: boolean;
  itemCount: number;
  /**
   * TMDB-Posterpfade der bis zu 4 zuletzt hinzugefügten Einträge mit Poster (neueste zuerst).
   * Älteren Antworten kann das Feld fehlen; lesen über {@link previewPostersOf}.
   */
  previewPosters: string[];
  createdAt: string;
  updatedAt: string;
}

/** Höchstzahl Poster in der Vorschau einer Liste (identisch mit der API). */
export const WATCHLIST_PREVIEW_POSTERS = 4;

/**
 * Posterpfade der Vorschau einer Liste; fehlendes oder ungültiges Feld ergibt `[]`, leere oder
 * nicht-textliche Einträge werden ausgelassen, höchstens {@link WATCHLIST_PREVIEW_POSTERS}.
 */
export function previewPostersOf(list: { previewPosters?: unknown }): string[] {
  if (!Array.isArray(list.previewPosters)) {
    return [];
  }
  return list.previewPosters
    .filter((path): path is string => typeof path === "string" && path.trim() !== "")
    .slice(0, WATCHLIST_PREVIEW_POSTERS);
}

export interface WatchlistItem {
  id: string;
  watchlistId: string;
  /** Öffentliche Titel-ID, z. B. `movie-603` (nicht die interne Datenbank-ID). */
  titleId: string;
  status: WatchStatus;
  addedAt: string;
  updatedAt: string;
  /** Bewertung des Listeneigentümers (1–10 Punkte); fehlt in manchen Antworten. */
  score?: number | null;
  /**
   * Platz in der selbst gewählten Schaureihenfolge von «Geplant» (0 = zuerst); `null` oder fehlend,
   * wenn nie sortiert. Wird bei Statuswechsel zurückgesetzt.
   */
  position?: number | null;
  title: {
    /** Öffentliche Titel-ID, z. B. `movie-603` (identisch mit `titleId`). */
    id: string;
    type: TitleType;
    tmdbId: number;
    name: string;
    posterPath: string | null;
    releaseDate: string | null;
  };
}

/**
 * Einträge in Anzeigereihenfolge wie die API: zuerst nach Position (nur in «Geplant» gesetzt),
 * dann die übrigen, neueste zuerst. Gibt ein neues Array zurück.
 */
export function sortWatchlistItems<T extends Pick<WatchlistItem, "id" | "addedAt" | "position">>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => {
    const pa = typeof a.position === "number" ? a.position : null;
    const pb = typeof b.position === "number" ? b.position : null;
    if (pa !== null || pb !== null) {
      if (pa === null) return 1;
      if (pb === null) return -1;
      if (pa !== pb) return pa - pb;
    }
    if (a.addedAt !== b.addedAt) {
      return a.addedAt < b.addedAt ? 1 : -1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** Verschiebt den Eintrag an `from` nach `to` (beide Indizes in `items`); neues Array. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) {
    return next;
  }
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved as T);
  return next;
}

export interface WatchlistMembership {
  watchlistId: string;
  watchlistName: string;
  isDefault: boolean;
  itemId: string;
  status: WatchStatus;
}

export const WATCH_STATUS_OPTIONS: readonly { value: WatchStatus; label: string }[] = [
  { value: "WATCHING", label: "Läuft" },
  { value: "PLANNED", label: "Geplant" },
  { value: "WATCHED", label: "Gesehen" },
];

export const WATCH_STATUS_LABELS: Record<WatchStatus, string> = {
  PLANNED: "Geplant",
  WATCHING: "Läuft",
  WATCHED: "Gesehen",
};

export function isWatchStatus(value: unknown): value is WatchStatus {
  return value === "PLANNED" || value === "WATCHING" || value === "WATCHED";
}

/** Filter der Listendetailseite: Wert des URL-Parameters `?status=` (klein geschrieben). */
export type StatusFilter = "all" | WatchStatus;

export const STATUS_FILTERS: readonly { value: StatusFilter; label: string; param?: string }[] = [
  { value: "all", label: "Alle" },
  { value: "WATCHING", label: "Läuft", param: "watching" },
  { value: "PLANNED", label: "Geplant", param: "planned" },
  { value: "WATCHED", label: "Gesehen", param: "watched" },
];

/** Liest `?status=` (z. B. `planned`, Gross/klein egal); Unbekanntes ergibt «alle». */
export function parseStatusFilter(value: unknown): StatusFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") {
    return "all";
  }
  const upper = raw.trim().toUpperCase();
  return isWatchStatus(upper) ? upper : "all";
}

/** URL der Listendetailseite mit Filter. */
export function watchlistHref(id: string, filter: StatusFilter = "all"): string {
  const base = `/watchlists/${encodeURIComponent(id)}`;
  return filter === "all" ? base : `${base}?status=${filter.toLowerCase()}`;
}

/** Link auf die Titel-Detailseite, z. B. `/titles/movie-603`. */
export function titleHref(item: Pick<WatchlistItem["title"], "type" | "tmdbId">): string {
  return `/titles/${item.type}-${item.tmdbId}`;
}

/** Prüft einen Listennamen wie die API (getrimmt, 1–60 Zeichen); liefert die Fehlermeldung. */
export function validateWatchlistName(name: string): string | undefined {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return "Bitte gib einen Namen ein.";
  }
  if (trimmed.length > WATCHLIST_NAME_MAX_LENGTH) {
    return `Der Name darf höchstens ${WATCHLIST_NAME_MAX_LENGTH} Zeichen lang sein.`;
  }
  return undefined;
}

/** Übersetzt Fehler der Watchlist-API in verständliche deutsche Meldungen. */
export function watchlistErrorMessage(error: AuthRequestError): string {
  switch (error.code) {
    case "WATCHLIST_NAME_TAKEN":
      return "Du hast bereits eine Liste mit diesem Namen. Bitte wähle einen anderen Namen.";
    case "ALREADY_IN_WATCHLIST":
      return "Dieser Titel ist bereits in der gewählten Liste.";
    case "WATCHLIST_FULL":
      return "Die Liste ist voll. Bitte entferne zuerst Einträge oder wähle eine andere Liste.";
    case "WATCHLIST_LIMIT_REACHED":
      return "Du hast die maximale Anzahl Listen erreicht. Lösche zuerst eine Liste.";
    case "DEFAULT_WATCHLIST":
      return "Die Standardliste kann nicht gelöscht werden.";
    case "PLANNED_ORDER_OUTDATED":
      return "Die Liste hat sich inzwischen geändert. Bitte lade die Seite neu und sortiere erneut.";
    case "TMDB_UNAVAILABLE":
      return "Die Titeldaten können gerade nicht geladen werden. Bitte versuche es später erneut.";
    default:
      break;
  }
  switch (error.status) {
    case 0:
      return "Der Server ist nicht erreichbar. Bitte prüfe deine Verbindung und versuche es erneut.";
    case 400:
      return "Die Eingabe ist ungültig. Bitte prüfe sie und versuche es erneut.";
    case 401:
      return "Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.";
    case 404:
      return "Die Liste oder der Eintrag wurde nicht gefunden. Bitte lade die Seite neu.";
    case 409:
      return "Die Aktion ist wegen eines Konflikts nicht möglich. Bitte lade die Seite neu.";
    case 429:
      return "Zu viele Anfragen. Bitte warte einen Moment und versuche es später erneut.";
    default:
      return "Die Aktion ist fehlgeschlagen. Bitte versuche es später erneut.";
  }
}
