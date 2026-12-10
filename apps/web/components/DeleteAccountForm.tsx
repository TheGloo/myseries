"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import { FormField } from "@/components/FormField";
import { authErrorMessage, PASSWORD_MAX_LENGTH } from "@/lib/auth";
import { deleteAccount } from "@/lib/auth-client";

import formStyles from "./SettingsForm.module.css";

/** Ziel nach dem Löschen: Anmeldeseite mit Bestätigung (die Session ist dann beendet). */
export const ACCOUNT_DELETED_PATH = "/login?konto=geloescht";

type Errors = { password?: string; confirm?: string };

/**
 * Formular «Konto löschen» (POST /api/me/delete). Verlangt das aktuelle Passwort und eine
 * ausdrückliche Bestätigung, weil sich das Löschen nicht rückgängig machen lässt.
 */
export function DeleteAccountForm() {
  const router = useRouter();
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const confirmed = data.get("confirm") === "on";

    const fieldErrors: Errors = {};
    if (password.length === 0) {
      fieldErrors.password = "Bitte gib dein Passwort ein.";
    }
    if (!confirmed) {
      fieldErrors.confirm = "Bitte bestätige, dass du dein Konto endgültig löschen willst.";
    }
    setErrors(fieldErrors);
    setFormError(null);
    if (fieldErrors.password || fieldErrors.confirm) {
      return;
    }

    setPending(true);
    const result = await deleteAccount(password);
    if (result.ok) {
      router.replace(ACCOUNT_DELETED_PATH);
      router.refresh();
      return;
    }
    setPending(false);
    if (result.error.status === 401 && result.error.code === "INVALID_CREDENTIALS") {
      setErrors({ password: "Das Passwort ist falsch." });
      return;
    }
    setFormError(authErrorMessage(result.error));
  }

  return (
    <form className={formStyles.form} onSubmit={handleSubmit} noValidate aria-label="Konto löschen">
      {formError ? (
        <p role="alert" className={`error ${formStyles.message}`}>
          {formError}
        </p>
      ) : null}
      <FormField
        name="password"
        label="Passwort"
        type="password"
        autoComplete="current-password"
        required
        maxLength={PASSWORD_MAX_LENGTH}
        error={errors.password}
      />
      <div className="form-field">
        <label className="checkbox-field">
          <input
            type="checkbox"
            name="confirm"
            aria-invalid={errors.confirm ? true : undefined}
            aria-describedby={errors.confirm ? "field-confirm-error" : undefined}
          />
          Ich verstehe, dass mein Konto und alle Daten endgültig gelöscht werden.
        </label>
        {errors.confirm ? (
          <p id="field-confirm-error" className="form-error">
            {errors.confirm}
          </p>
        ) : null}
      </div>
      <div className={formStyles.actions}>
        <button
          type="submit"
          className={`btn btn-danger ${formStyles.submit}`}
          disabled={pending}
          aria-busy={pending || undefined}
        >
          {pending ? "Wird gelöscht …" : "Konto endgültig löschen"}
        </button>
      </div>
    </form>
  );
}
