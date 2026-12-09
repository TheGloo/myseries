"use client";

import { type FormEvent, useEffect, useState } from "react";

import { ReminderField } from "@/components/ReminderField";
import {
  ALERT_TYPE_FIELDS,
  type AlertPreferences,
  alertErrorMessage,
  fetchAlertPreferences,
  parseReminderDraft,
  reminderDraftFrom,
  type ReminderDraft,
  updateAlertPreferences,
} from "@/lib/alerts";

type LoadState = "loading" | "ready" | "error";

type Switches = Pick<AlertPreferences, "newSeason" | "newEpisode" | "releaseDate" | "emailEnabled">;

/**
 * Globale Benachrichtigungs-Einstellungen (GET/PUT /api/alerts/preferences): Alert-Typen,
 * Erinnerung und E-Mail-Benachrichtigungen.
 */
export function AlertPreferencesForm() {
  const [state, setState] = useState<LoadState>("loading");
  const [switches, setSwitches] = useState<Switches>({
    newSeason: true,
    newEpisode: true,
    releaseDate: true,
    emailEnabled: true,
  });
  const [reminder, setReminder] = useState<ReminderDraft>(reminderDraftFrom(null));
  const [reminderError, setReminderError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function apply(preferences: AlertPreferences) {
    setSwitches({
      newSeason: preferences.newSeason,
      newEpisode: preferences.newEpisode,
      releaseDate: preferences.releaseDate,
      emailEnabled: preferences.emailEnabled,
    });
    setReminder(reminderDraftFrom(preferences.reminderDaysBefore));
  }

  useEffect(() => {
    let cancelled = false;
    void fetchAlertPreferences().then((result) => {
      if (cancelled) {
        return;
      }
      if (!result.ok) {
        setState("error");
        return;
      }
      apply(result.data);
      setState("ready");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setSuccess(null);
    const parsed = parseReminderDraft(reminder);
    if (!parsed.ok) {
      setReminderError(parsed.error);
      return;
    }
    setReminderError(null);
    setPending(true);
    const result = await updateAlertPreferences({ ...switches, reminderDaysBefore: parsed.value });
    setPending(false);
    if (result.ok) {
      apply(result.data);
      setSuccess("Benachrichtigungen gespeichert.");
      return;
    }
    setFormError(alertErrorMessage(result.error));
  }

  if (state === "loading") {
    return <p role="status">Einstellungen werden geladen …</p>;
  }
  if (state === "error") {
    return (
      <p role="alert" className="error">
        Die Einstellungen konnten nicht geladen werden. Bitte versuche es später erneut.
      </p>
    );
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit} noValidate>
      {formError ? (
        <p role="alert" className="error">
          {formError}
        </p>
      ) : null}
      {success ? (
        <p role="status" className="notice">
          {success}
        </p>
      ) : null}
      <fieldset className="alert-switches">
        <legend>Benachrichtigen bei</legend>
        {ALERT_TYPE_FIELDS.map((field) => (
          <label key={field.name} className="checkbox-field">
            <input
              type="checkbox"
              checked={switches[field.name]}
              onChange={(event) =>
                setSwitches((current) => ({ ...current, [field.name]: event.target.checked }))
              }
            />{" "}
            {field.label}
          </label>
        ))}
      </fieldset>
      <ReminderField
        idPrefix="alert-reminder"
        label="Erinnerung vor Erscheinungsterminen"
        value={reminder}
        onChange={setReminder}
        error={reminderError}
      />
      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={switches.emailEnabled}
          onChange={(event) =>
            setSwitches((current) => ({ ...current, emailEnabled: event.target.checked }))
          }
        />{" "}
        E-Mail-Benachrichtigungen
      </label>
      <button type="submit" disabled={pending}>
        {pending ? "Wird gespeichert …" : "Einstellungen speichern"}
      </button>
    </form>
  );
}
