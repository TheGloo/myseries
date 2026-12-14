import { ContentEventType } from "@myseries/db";

/** Höchster zulässiger Erinnerungsabstand in Tagen (DB-Constraint ebenfalls 0–30). */
export const MAX_REMINDER_DAYS_BEFORE = 30;

/** Globale Alert-Einstellungen eines Users (Spalten von UserAlertPreferences). */
export interface AlertPreferences {
  newSeason: boolean;
  newEpisode: boolean;
  releaseDate: boolean;
  emailEnabled: boolean;
  /** Erinnerung so viele Tage vor einem Termin; null = keine Erinnerung. */
  reminderDaysBefore: number | null;
}

/** Gespeicherte Einstellungen eines Users für einen Titel (Spalten von TitleAlertSetting). */
export interface TitleAlertOverrides {
  /** false schaltet alle Alerts (inkl. Erinnerungen) für den Titel aus. */
  enabled: boolean;
  /** null = globalen Wert übernehmen. */
  newSeason: boolean | null;
  newEpisode: boolean | null;
  releaseDate: boolean | null;
  /** true: reminderDaysBefore dieses Titels gilt statt des globalen Werts. */
  reminderOverride: boolean;
  /** Nur mit reminderOverride=true wirksam; null = keine Erinnerung. */
  reminderDaysBefore: number | null;
}

/** Effektiv geltende Einstellungen für einen User und einen Titel. */
export interface EffectiveAlertSettings {
  enabled: boolean;
  newSeason: boolean;
  newEpisode: boolean;
  releaseDate: boolean;
  emailEnabled: boolean;
  reminderDaysBefore: number | null;
}

/** Defaults ohne gespeicherte globale Einstellungen. */
export const DEFAULT_ALERT_PREFERENCES: Readonly<AlertPreferences> = Object.freeze({
  newSeason: true,
  newEpisode: true,
  releaseDate: true,
  emailEnabled: true,
  reminderDaysBefore: null,
});

/**
 * Berechnet die effektiven Einstellungen aus globalen Einstellungen und Titel-Einstellung.
 * Fehlende globale Einstellungen bedeuten Defaults. Alerts sind pro Titel opt-in: Ohne
 * Titel-Einstellung (oder mit enabled=false) gibt es für den Titel keine Alerts, auch keine
 * Erinnerungen. Mit enabled=true schlägt der Titel-Override den globalen Wert; E-Mail ist nur
 * global steuerbar.
 */
export function resolveAlertSettings(
  prefs: AlertPreferences | null | undefined,
  titleSetting: TitleAlertOverrides | null | undefined,
): EffectiveAlertSettings {
  const global = prefs ?? DEFAULT_ALERT_PREFERENCES;

  if (!titleSetting?.enabled) {
    return {
      enabled: false,
      newSeason: false,
      newEpisode: false,
      releaseDate: false,
      emailEnabled: global.emailEnabled,
      reminderDaysBefore: null,
    };
  }

  return {
    enabled: true,
    newSeason: titleSetting?.newSeason ?? global.newSeason,
    newEpisode: titleSetting?.newEpisode ?? global.newEpisode,
    releaseDate: titleSetting?.releaseDate ?? global.releaseDate,
    emailEnabled: global.emailEnabled,
    reminderDaysBefore: titleSetting?.reminderOverride
      ? titleSetting.reminderDaysBefore
      : global.reminderDaysBefore,
  };
}

/** Ob ein ContentEvent dieses Typs gemäss den effektiven Einstellungen einen Alert auslöst. */
export function eventTypeEnabled(
  settings: EffectiveAlertSettings,
  type: ContentEventType,
): boolean {
  if (!settings.enabled) {
    return false;
  }
  switch (type) {
    case ContentEventType.NEW_SEASON:
      return settings.newSeason;
    case ContentEventType.NEW_EPISODE:
      return settings.newEpisode;
    case ContentEventType.RELEASE_DATE:
    case ContentEventType.DATE_CHANGED:
      return settings.releaseDate;
    default: {
      const unknownType: never = type;
      throw new Error(`Unbekannter ContentEventType: ${String(unknownType)}`);
    }
  }
}
