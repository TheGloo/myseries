/**
 * Benachrichtigungen (Antwort von GET /notifications) und ihre deutschen Anzeigetexte.
 */

import { formatDate } from "@/lib/format";

export type NotificationType =
  "NEW_SEASON" | "NEW_EPISODE" | "RELEASE_DATE" | "DATE_CHANGED" | "REMINDER";

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: { id: string; name: string; type: "movie" | "tv" };
  seasonNumber: number | null;
  episodeNumber: number | null;
  eventDate: string | null;
  previousDate: string | null;
  /** Nur bei REMINDER: Tage bis zum Termin (0 = heute). */
  daysUntil: number | null;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationPage {
  notifications: AppNotification[];
  nextCursor: string | null;
}

/** Ab diesem Wert zeigt die Glocke «99+». */
export const MAX_BADGE_COUNT = 99;

/** Zähler für die Glocke: leer bei 0, ab 100 «99+». */
export function formatBadgeCount(count: number): string | null {
  if (count <= 0) {
    return null;
  }
  return count > MAX_BADGE_COUNT ? `${MAX_BADGE_COUNT}+` : String(count);
}

function onDate(date: string | null): string {
  const formatted = formatDate(date);
  return formatted ? ` am ${formatted}` : "";
}

function reminderWhen(daysUntil: number | null): string {
  if (daysUntil === null) {
    return "bald";
  }
  if (daysUntil <= 0) {
    return "heute";
  }
  return daysUntil === 1 ? "in 1 Tag" : `in ${daysUntil} Tagen`;
}

/** Deutscher Anzeigetext einer Benachrichtigung je nach Typ. */
export function notificationText(notification: AppNotification): string {
  const name = notification.title.name;
  const { seasonNumber, episodeNumber } = notification;
  switch (notification.type) {
    case "NEW_SEASON":
      return seasonNumber === null
        ? `Neue Staffel von ${name}${onDate(notification.eventDate)}`
        : `Neue Staffel: ${name} – Staffel ${seasonNumber}${onDate(notification.eventDate)}`;
    case "NEW_EPISODE": {
      const episode =
        seasonNumber !== null && episodeNumber !== null
          ? ` – Staffel ${seasonNumber}, Episode ${episodeNumber}`
          : "";
      return `Neue Episode: ${name}${episode}${onDate(notification.eventDate)}`;
    }
    case "RELEASE_DATE":
      return `Erscheinungstermin: ${name} erscheint${onDate(notification.eventDate)}`;
    case "DATE_CHANGED": {
      const previous = formatDate(notification.previousDate);
      return `Terminänderung: ${name} erscheint neu${onDate(notification.eventDate)}${
        previous ? ` (bisher ${previous})` : ""
      }`;
    }
    case "REMINDER":
      return `Erinnerung: ${name} erscheint ${reminderWhen(notification.daysUntil)}`;
  }
}
