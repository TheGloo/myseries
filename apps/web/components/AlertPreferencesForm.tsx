"use client";

import { type FormEvent, useEffect, useState } from "react";

import { ReminderField } from "@/components/ReminderField";
import { Switch } from "@/components/Switch";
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

import formStyles from "./SettingsForm.module.css";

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
    <form
      className={formStyles.form}
      onSubmit={handleSubmit}
      noValidate
      aria-label="Benachrichtigungs-Einstellungen"
    >
      {formError ? (
        <p role="alert" className={`error ${formStyles.message}`}>
          {formError}
        </p>
      ) : null}
      {success ? (
        <p role="status" className={`notice ${formStyles.message}`}>
          {success}
        </p>
      ) : null}
      <fieldset className={formStyles.group}>
        <legend>Benachrichtigen bei</legend>
        {ALERT_TYPE_FIELDS.map((field) => (
          <Switch
            key={field.name}
            name={field.name}
            label={field.label}
            checked={switches[field.name]}
            onChange={(checked) =>
              setSwitches((current) => ({ ...current, [field.name]: checked }))
            }
          />
        ))}
      </fieldset>
      <ReminderField
        idPrefix="alert-reminder"
        label="Erinnerung vor Erscheinungsterminen"
        value={reminder}
        onChange={setReminder}
        error={reminderError}
      />
      <Switch
        name="emailEnabled"
        label="E-Mail-Benachrichtigungen"
        checked={switches.emailEnabled}
        onChange={(checked) => setSwitches((current) => ({ ...current, emailEnabled: checked }))}
      />
      <div className={formStyles.actions}>
        <button
          type="submit"
          className={`btn btn-primary ${formStyles.submit}`}
          disabled={pending}
          aria-busy={pending || undefined}
        >
          {pending ? "Wird gespeichert …" : "Einstellungen speichern"}
        </button>
      </div>
    </form>
  );
}
