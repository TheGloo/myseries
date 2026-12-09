import { ContentEventType } from "@myseries/db";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_ALERT_PREFERENCES,
  eventTypeEnabled,
  resolveAlertSettings,
  type AlertPreferences,
  type TitleAlertOverrides,
} from "./settings.js";

const noOverrides: TitleAlertOverrides = {
  enabled: true,
  newSeason: null,
  newEpisode: null,
  releaseDate: null,
  reminderOverride: false,
  reminderDaysBefore: null,
};

const globalPrefs: AlertPreferences = {
  newSeason: false,
  newEpisode: true,
  releaseDate: false,
  emailEnabled: false,
  reminderDaysBefore: 3,
};

describe("resolveAlertSettings", () => {
  it("liefert ohne Datensätze die Defaults", () => {
    expect(resolveAlertSettings(null, null)).toEqual({
      enabled: true,
      newSeason: true,
      newEpisode: true,
      releaseDate: true,
      emailEnabled: true,
      reminderDaysBefore: null,
    });
    expect(resolveAlertSettings(undefined, undefined)).toEqual(
      resolveAlertSettings(DEFAULT_ALERT_PREFERENCES, noOverrides),
    );
  });

  it("übernimmt die globalen Werte, wenn der Titel keine Overrides hat", () => {
    expect(resolveAlertSettings(globalPrefs, noOverrides)).toEqual({
      enabled: true,
      newSeason: false,
      newEpisode: true,
      releaseDate: false,
      emailEnabled: false,
      reminderDaysBefore: 3,
    });
  });

  it("Override pro Titel schlägt den globalen Wert", () => {
    const result = resolveAlertSettings(globalPrefs, {
      ...noOverrides,
      newSeason: true,
      newEpisode: false,
      reminderOverride: true,
      reminderDaysBefore: 7,
    });
    expect(result).toMatchObject({
      newSeason: true,
      newEpisode: false,
      releaseDate: false,
      reminderDaysBefore: 7,
    });
  });

  it("enabled=false deaktiviert alles inkl. Erinnerung", () => {
    const result = resolveAlertSettings(DEFAULT_ALERT_PREFERENCES, {
      ...noOverrides,
      enabled: false,
      newSeason: true,
      reminderOverride: true,
      reminderDaysBefore: 5,
    });
    expect(result).toEqual({
      enabled: false,
      newSeason: false,
      newEpisode: false,
      releaseDate: false,
      emailEnabled: true,
      reminderDaysBefore: null,
    });
    for (const type of Object.values(ContentEventType)) {
      expect(eventTypeEnabled(result, type)).toBe(false);
    }
  });

  it("Reminder-Override ohne Abstand schaltet die globale Erinnerung aus", () => {
    const result = resolveAlertSettings(globalPrefs, {
      ...noOverrides,
      reminderOverride: true,
      reminderDaysBefore: null,
    });
    expect(result.reminderDaysBefore).toBeNull();
  });

  it("Reminder-Override 0 Tage ist gültig (am Tag selbst)", () => {
    const result = resolveAlertSettings(globalPrefs, {
      ...noOverrides,
      reminderOverride: true,
      reminderDaysBefore: 0,
    });
    expect(result.reminderDaysBefore).toBe(0);
  });

  it("ohne aktiven Reminder-Override wird ein gespeicherter Abstand ignoriert", () => {
    const result = resolveAlertSettings(globalPrefs, { ...noOverrides, reminderDaysBefore: 10 });
    expect(result.reminderDaysBefore).toBe(3);
  });
});

describe("eventTypeEnabled", () => {
  const settings = resolveAlertSettings(
    { ...DEFAULT_ALERT_PREFERENCES, newSeason: false, newEpisode: true, releaseDate: false },
    null,
  );

  it.each([
    [ContentEventType.NEW_SEASON, false],
    [ContentEventType.NEW_EPISODE, true],
    [ContentEventType.RELEASE_DATE, false],
    [ContentEventType.DATE_CHANGED, false],
  ] as const)("%s → %s", (type, expected) => {
    expect(eventTypeEnabled(settings, type)).toBe(expected);
  });

  it("Termin-Ereignisse folgen releaseDate", () => {
    const on = resolveAlertSettings({ ...DEFAULT_ALERT_PREFERENCES, newSeason: false }, null);
    expect(eventTypeEnabled(on, ContentEventType.RELEASE_DATE)).toBe(true);
    expect(eventTypeEnabled(on, ContentEventType.DATE_CHANGED)).toBe(true);
    expect(eventTypeEnabled(on, ContentEventType.NEW_SEASON)).toBe(false);
  });
});
