"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";

import { ReminderField } from "@/components/ReminderField";
import {
  ALERT_TYPE_FIELDS,
  type AlertPreferences,
  alertErrorMessage,
  DEFAULT_TITLE_OVERRIDES,
  describeReminder,
  describeSwitch,
  type EffectiveAlertSettings,
  fetchAlertPreferences,
  fetchTitleAlertSettings,
  parseReminderDraft,
  reminderDraftFrom,
  type ReminderDraft,
  resetTitleAlertSettings,
  type TitleAlertOverrides,
  type TitleAlertSettingsInput,
  type TitleAlertSettingsResponse,
  updateTitleAlertSettings,
} from "@/lib/alerts";
import type { TitleType } from "@/lib/api";
import { fetchMemberships } from "@/lib/watchlist-client";

import styles from "./TitleAlertSettings.module.css";

interface TitleAlertSettingsProps {
  /** Öffentliche Titel-ID, z. B. `movie-603`. */
  titlePublicId: string;
  titleType: TitleType;
  loggedIn: boolean;
}

type LoadState = "loading" | "ready" | "error" | "hidden";

/** Auswahl pro Alert-Typ: globalen Wert übernehmen, an oder aus. */
type TypeChoice = "default" | "on" | "off";

interface Draft {
  enabled: boolean;
  newSeason: TypeChoice;
  newEpisode: TypeChoice;
  releaseDate: TypeChoice;
  reminderOverride: boolean;
  reminder: ReminderDraft;
}

function toChoice(value: boolean | null): TypeChoice {
  return value === null ? "default" : value ? "on" : "off";
}

function fromChoice(choice: TypeChoice): boolean | null {
  return choice === "default" ? null : choice === "on";
}

function isTypeChoice(value: string): value is TypeChoice {
  return value === "default" || value === "on" || value === "off";
}

function draftFrom(overrides: TitleAlertOverrides): Draft {
  return {
    enabled: overrides.enabled,
    newSeason: toChoice(overrides.newSeason),
    newEpisode: toChoice(overrides.newEpisode),
    releaseDate: toChoice(overrides.releaseDate),
    reminderOverride: overrides.reminderOverride,
    reminder: reminderDraftFrom(overrides.reminderOverride ? overrides.reminderDaysBefore : null),
  };
}

/** Effektive Werte ohne Titel-Einstellung: Alerts sind pro Titel opt-in, also aus. */
function effectiveWithoutSetting(preferences: AlertPreferences): EffectiveAlertSettings {
  return {
    enabled: false,
    newSeason: false,
    newEpisode: false,
    releaseDate: false,
    emailEnabled: preferences.emailEnabled,
    reminderDaysBefore: null,
  };
}

/**
 * Bereich «Benachrichtigungen» auf der Titel-Detailseite: Alerts für den Titel an/aus (Standard: aus), Typen und
 * Erinnerung abweichend von den globalen Einstellungen, Zurücksetzen auf den Standard.
 * Ohne Login wird nichts angezeigt.
 */
export function TitleAlertSettings({
  titlePublicId,
  titleType,
  loggedIn,
}: TitleAlertSettingsProps) {
  const [state, setState] = useState<LoadState>(loggedIn ? "loading" : "hidden");
  const [preferences, setPreferences] = useState<AlertPreferences | null>(null);
  const [settings, setSettings] = useState<TitleAlertSettingsResponse | null>(null);
  const [inWatchlist, setInWatchlist] = useState(true);
  const [draft, setDraft] = useState<Draft>(draftFrom(DEFAULT_TITLE_OVERRIDES));
  const [reminderError, setReminderError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!loggedIn) {
      return;
    }
    let cancelled = false;
    void Promise.all([
      fetchTitleAlertSettings(titlePublicId),
      fetchAlertPreferences(),
      fetchMemberships(titlePublicId),
    ]).then(([settingsResult, preferencesResult, membershipResult]) => {
      if (cancelled) {
        return;
      }
      const results = [settingsResult, preferencesResult, membershipResult];
      if (results.some((result) => !result.ok && result.error.status === 401)) {
        // Session abgelaufen: Bereich wie ohne Login ausblenden.
        setState("hidden");
        return;
      }
      if (!settingsResult.ok || !preferencesResult.ok || !membershipResult.ok) {
        setState("error");
        return;
      }
      setSettings(settingsResult.data);
      setPreferences(preferencesResult.data);
      setInWatchlist(membershipResult.data.memberships.length > 0);
      setDraft(draftFrom(settingsResult.data.overrides));
      setState("ready");
    });
    return () => {
      cancelled = true;
    };
  }, [loggedIn, titlePublicId]);

  if (state === "hidden") {
    return null;
  }

  const isSeries = titleType === "tv";
  const typeFields = ALERT_TYPE_FIELDS.filter((field) => isSeries || !field.seriesOnly);

  function resetMessages() {
    setFormError(null);
    setSuccess(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    resetMessages();
    let reminderDaysBefore: number | null = null;
    if (draft.reminderOverride) {
      const parsed = parseReminderDraft(draft.reminder);
      if (!parsed.ok) {
        setReminderError(parsed.error);
        return;
      }
      reminderDaysBefore = parsed.value;
    }
    setReminderError(null);

    const input: TitleAlertSettingsInput = {
      enabled: draft.enabled,
      releaseDate: fromChoice(draft.releaseDate),
      reminderOverride: draft.reminderOverride,
    };
    if (isSeries) {
      input.newSeason = fromChoice(draft.newSeason);
      input.newEpisode = fromChoice(draft.newEpisode);
    }
    if (draft.reminderOverride) {
      input.reminderDaysBefore = reminderDaysBefore;
    }

    setPending(true);
    const result = await updateTitleAlertSettings(titlePublicId, input);
    setPending(false);
    if (!result.ok) {
      setFormError(alertErrorMessage(result.error));
      return;
    }
    setSettings(result.data);
    setDraft(draftFrom(result.data.overrides));
    setSuccess("Benachrichtigungen für diesen Titel gespeichert.");
  }

  async function handleReset() {
    resetMessages();
    setPending(true);
    const result = await resetTitleAlertSettings(titlePublicId);
    setPending(false);
    if (!result.ok) {
      setFormError(alertErrorMessage(result.error));
      return;
    }
    setReminderError(null);
    setDraft(draftFrom(DEFAULT_TITLE_OVERRIDES));
    setSettings((current) =>
      current && preferences
        ? {
            ...current,
            overrides: { ...DEFAULT_TITLE_OVERRIDES },
            isCustomized: false,
            effective: effectiveWithoutSetting(preferences),
          }
        : current,
    );
    setSuccess("Benachrichtigungen auf den Standard zurückgesetzt.");
  }

  return (
    <section aria-labelledby="alerts-heading" className={styles.panel}>
      <div className={styles.header}>
        <h2 id="alerts-heading" className={styles.heading}>
          Benachrichtigungen
        </h2>
        {state === "ready" && settings ? (
          <span className={settings.effective.enabled ? "badge badge-accent" : "badge"}>
            {settings.effective.enabled ? "Alerts aktiv" : "Alerts aus"}
          </span>
        ) : null}
      </div>
      {state === "loading" ? (
        <p role="status" className={styles.loading}>
          Benachrichtigungen werden geladen …
        </p>
      ) : state === "error" || !settings || !preferences ? (
        <p role="alert" className={`error ${styles.text}`}>
          Die Benachrichtigungen konnten nicht geladen werden. Bitte versuche es später erneut.
        </p>
      ) : (
        <>
          {!inWatchlist ? (
            <p className="form-hint">
              Dieser Titel ist in keiner deiner Watchlists. Alerts gibt es nur für Titel in einer
              Watchlist.
            </p>
          ) : null}
          {formError ? (
            <p role="alert" className={`error ${styles.text}`}>
              {formError}
            </p>
          ) : null}
          {success ? (
            <p role="status" className={`notice ${styles.text}`}>
              {success}
            </p>
          ) : null}
          <form className={styles.form} onSubmit={handleSubmit} noValidate>
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, enabled: event.target.checked }))
                }
              />{" "}
              Alerts für diesen Titel
            </label>
            {draft.enabled ? (
              <>
                {typeFields.map((field) => {
                  const id = `title-alert-${field.name}`;
                  return (
                    <div className="form-field" key={field.name}>
                      <label htmlFor={id}>{field.label}</label>
                      <select
                        id={id}
                        value={draft[field.name]}
                        onChange={(event) => {
                          const next = event.target.value;
                          if (isTypeChoice(next)) {
                            setDraft((current) => ({ ...current, [field.name]: next }));
                          }
                        }}
                      >
                        <option value="default">
                          Standard verwenden ({describeSwitch(preferences[field.name])})
                        </option>
                        <option value="on">An</option>
                        <option value="off">Aus</option>
                      </select>
                    </div>
                  );
                })}
                <label className="checkbox-field">
                  <input
                    type="checkbox"
                    checked={draft.reminderOverride}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        reminderOverride: event.target.checked,
                      }))
                    }
                  />{" "}
                  Eigene Erinnerung für diesen Titel
                </label>
                {draft.reminderOverride ? (
                  <ReminderField
                    idPrefix="title-alert-reminder"
                    label="Erinnerung"
                    value={draft.reminder}
                    onChange={(reminder) => setDraft((current) => ({ ...current, reminder }))}
                    error={reminderError}
                  />
                ) : (
                  <p className="form-hint">
                    {`Erinnerung: Standard verwenden (${describeReminder(preferences.reminderDaysBefore)})`}
                  </p>
                )}
              </>
            ) : (
              <p className="form-hint">
                Für diesen Titel erhältst du keine Benachrichtigungen. Alerts sind standardmässig
                aus; setze das Häkchen, um sie für diesen Titel einzuschalten.
              </p>
            )}
            <p className="form-hint" data-testid="title-alerts-effective">
              Gespeichert wirksam:{" "}
              {settings.effective.enabled
                ? [
                    ...typeFields.map(
                      (field) => `${field.label} ${describeSwitch(settings.effective[field.name])}`,
                    ),
                    `Erinnerung ${describeReminder(settings.effective.reminderDaysBefore)}`,
                  ].join(", ")
                : "keine Alerts"}
              . E-Mail-Benachrichtigungen stellst du in den{" "}
              <Link href="/einstellungen/benachrichtigungen">Kontoeinstellungen</Link> ein.
            </p>
            <div className={`form-actions ${styles.actions}`}>
              <button
                type="submit"
                className="btn btn-secondary"
                disabled={pending}
                aria-busy={pending || undefined}
              >
                {pending ? "Wird gespeichert …" : "Speichern"}
              </button>
              {settings.isCustomized ? (
                <button
                  type="button"
                  className="btn btn-text"
                  onClick={handleReset}
                  disabled={pending}
                >
                  Auf Standard zurücksetzen
                </button>
              ) : null}
            </div>
          </form>
        </>
      )}
    </section>
  );
}
