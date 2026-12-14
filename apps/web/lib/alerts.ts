/**
 * Alert-Einstellungen (global und pro Titel): Typen, Reminder-Hilfen, Fehlermeldungen und
 * Aufrufe aus dem Browser über den Proxy `/api/...` (Session-Cookie wird mitgesendet).
 */

import type { AuthRequestError } from "@/lib/auth";
import { requestApi } from "@/lib/auth-client";

/** Höchster zulässiger Erinnerungsabstand in Tagen (identisch mit der API). */
export const MAX_REMINDER_DAYS_BEFORE = 30;

/** Globale Alert-Einstellungen (GET/PUT /alerts/preferences). */
export interface AlertPreferences {
  newSeason: boolean;
  newEpisode: boolean;
  releaseDate: boolean;
  emailEnabled: boolean;
  /** Erinnerung so viele Tage vor einem Termin (0 = am Tag); null = keine Erinnerung. */
  reminderDaysBefore: number | null;
}

/** Gespeicherte Einstellungen für einen Titel; null = globalen Wert übernehmen. */
export interface TitleAlertOverrides {
  enabled: boolean;
  newSeason: boolean | null;
  newEpisode: boolean | null;
  releaseDate: boolean | null;
  reminderOverride: boolean;
  reminderDaysBefore: number | null;
}

export interface EffectiveAlertSettings {
  enabled: boolean;
  newSeason: boolean;
  newEpisode: boolean;
  releaseDate: boolean;
  emailEnabled: boolean;
  reminderDaysBefore: number | null;
}

/** Antwort von GET/PUT /titles/:id/alert-settings. */
export interface TitleAlertSettingsResponse {
  titleId: string;
  overrides: TitleAlertOverrides;
  isCustomized: boolean;
  effective: EffectiveAlertSettings;
}

/** Änderung an einem Titel (PUT /titles/:id/alert-settings, nicht angegebene Felder bleiben). */
export type TitleAlertSettingsInput = Partial<TitleAlertOverrides>;

export const DEFAULT_TITLE_OVERRIDES: Readonly<TitleAlertOverrides> = Object.freeze({
  enabled: false,
  newSeason: null,
  newEpisode: null,
  releaseDate: null,
  reminderOverride: false,
  reminderDaysBefore: null,
});

/** Alert-Typen mit Beschriftung; `seriesOnly` gibt es bei Filmen nicht. */
export const ALERT_TYPE_FIELDS: readonly {
  name: "newSeason" | "newEpisode" | "releaseDate";
  label: string;
  seriesOnly: boolean;
}[] = [
  { name: "newSeason", label: "Neue Staffel", seriesOnly: true },
  { name: "newEpisode", label: "Neue Episode", seriesOnly: true },
  { name: "releaseDate", label: "Erscheinungstermin", seriesOnly: false },
];

/** Reminder-Auswahl im Formular: aus, am Tag selbst oder X Tage vorher. */
export type ReminderMode = "off" | "same-day" | "before";

export interface ReminderDraft {
  mode: ReminderMode;
  /** Eingabe für «X Tage vorher» (als Text, damit ungültige Eingaben angezeigt werden können). */
  days: string;
}

export function reminderDraftFrom(value: number | null): ReminderDraft {
  if (value === null) {
    return { mode: "off", days: "1" };
  }
  if (value === 0) {
    return { mode: "same-day", days: "1" };
  }
  return { mode: "before", days: String(value) };
}

export function isReminderMode(value: string): value is ReminderMode {
  return value === "off" || value === "same-day" || value === "before";
}

/** Wandelt die Formulareingabe in den API-Wert um oder liefert eine Fehlermeldung. */
export function parseReminderDraft(
  draft: ReminderDraft,
): { ok: true; value: number | null } | { ok: false; error: string } {
  switch (draft.mode) {
    case "off":
      return { ok: true, value: null };
    case "same-day":
      return { ok: true, value: 0 };
    case "before": {
      const text = draft.days.trim();
      const days = Number(text);
      if (
        !/^[0-9]+$/.test(text) ||
        !Number.isInteger(days) ||
        days < 1 ||
        days > MAX_REMINDER_DAYS_BEFORE
      ) {
        return {
          ok: false,
          error: `Bitte gib eine ganze Zahl von 1 bis ${MAX_REMINDER_DAYS_BEFORE} Tagen ein.`,
        };
      }
      return { ok: true, value: days };
    }
  }
}

/** Lesbare Beschreibung eines Reminder-Werts. */
export function describeReminder(value: number | null): string {
  if (value === null) {
    return "keine Erinnerung";
  }
  if (value === 0) {
    return "am Tag selbst";
  }
  return value === 1 ? "1 Tag vorher" : `${value} Tage vorher`;
}

export function describeSwitch(value: boolean): string {
  return value ? "an" : "aus";
}

/** Deutsche Fehlermeldung für fehlgeschlagenes Speichern oder Zurücksetzen. */
export function alertErrorMessage(error: AuthRequestError): string {
  switch (error.status) {
    case 0:
      return "Der Server ist nicht erreichbar. Bitte prüfe deine Verbindung und versuche es erneut.";
    case 400:
      return "Die Eingaben sind ungültig. Bitte prüfe die Einstellungen und versuche es erneut.";
    case 401:
      return "Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.";
    case 404:
      return "Der Titel wurde nicht gefunden. Bitte lade die Seite neu.";
    case 429:
      return "Zu viele Anfragen. Bitte warte einen Moment und versuche es erneut.";
    default:
      return "Die Benachrichtigungen konnten nicht gespeichert werden. Bitte versuche es später erneut.";
  }
}

function titleSettingsUrl(titleId: string): string {
  return `/api/titles/${encodeURIComponent(titleId)}/alert-settings`;
}

export function fetchAlertPreferences() {
  return requestApi<AlertPreferences>("GET", "/api/alerts/preferences");
}

export function updateAlertPreferences(preferences: AlertPreferences) {
  return requestApi<AlertPreferences>("PUT", "/api/alerts/preferences", {
    newSeason: preferences.newSeason,
    newEpisode: preferences.newEpisode,
    releaseDate: preferences.releaseDate,
    emailEnabled: preferences.emailEnabled,
    reminderDaysBefore: preferences.reminderDaysBefore,
  });
}

export function fetchTitleAlertSettings(titleId: string) {
  return requestApi<TitleAlertSettingsResponse>("GET", titleSettingsUrl(titleId));
}

export function updateTitleAlertSettings(titleId: string, input: TitleAlertSettingsInput) {
  return requestApi<TitleAlertSettingsResponse>("PUT", titleSettingsUrl(titleId), input);
}

export function resetTitleAlertSettings(titleId: string) {
  return requestApi<undefined>("DELETE", titleSettingsUrl(titleId));
}

/** E-Mail-Benachrichtigungen per Abmeldelink abbestellen (ohne Session). */
export function unsubscribeAlertEmails(token: string) {
  return requestApi<undefined>("POST", "/api/alerts/unsubscribe", { token });
}
