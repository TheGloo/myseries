"use client";

import { type FormEvent, useState } from "react";

import { updatePrivacy } from "@/lib/auth-client";
import {
  effectiveVisibility,
  PRIVACY_FIELDS,
  privacyErrorMessage,
  type PrivacySettings,
  VISIBILITY_LABELS,
  VISIBILITY_OPTIONS,
  isVisibility,
} from "@/lib/privacy";

import formStyles from "./SettingsForm.module.css";

/** Formular «Privatsphäre» (PATCH /api/me/privacy) mit den serverseitig geladenen Werten. */
export function PrivacyForm({ initial }: { initial: PrivacySettings }) {
  const [settings, setSettings] = useState<PrivacySettings>(initial);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setSuccess(null);
    setPending(true);
    const result = await updatePrivacy(settings);
    setPending(false);
    if (result.ok) {
      if (result.data?.privacy) {
        setSettings(result.data.privacy);
      }
      setSuccess("Privatsphäre-Einstellungen gespeichert.");
      return;
    }
    setFormError(privacyErrorMessage(result.error));
  }

  return (
    <form
      className={formStyles.form}
      onSubmit={handleSubmit}
      noValidate
      aria-label="Privatsphäre-Einstellungen"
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
      <p className="form-hint">
        Watchlists und Statistiken sind nie offener sichtbar als dein Profil: Wer dein Profil nicht
        sehen darf, sieht auch deine Watchlists und Statistiken nicht.
      </p>
      {PRIVACY_FIELDS.map((field) => {
        const id = `field-${field.name}`;
        const hintId = `${id}-hint`;
        const value = settings[field.name];
        const effective =
          field.name === "profileVisibility"
            ? value
            : effectiveVisibility(value, settings.profileVisibility);
        const limitedId = `${id}-limited`;
        const limited = effective !== value;
        return (
          <div className="form-field" key={field.name}>
            <label htmlFor={id}>{field.label}</label>
            <select
              id={id}
              name={field.name}
              value={value}
              aria-describedby={limited ? `${hintId} ${limitedId}` : hintId}
              onChange={(event) => {
                const next = event.target.value;
                if (isVisibility(next)) {
                  setSettings((current) => ({ ...current, [field.name]: next }));
                }
              }}
            >
              {VISIBILITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <p id={hintId} className="form-hint">
              {field.hint}
            </p>
            {limited ? (
              <p id={limitedId} className="form-hint">
                Wirksam ist «{VISIBILITY_LABELS[effective]}», weil dein Profil so eingestellt ist.
              </p>
            ) : null}
          </div>
        );
      })}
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
