"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";

import { FormField } from "@/components/FormField";
import {
  authErrorMessage,
  EMAIL_MAX_LENGTH,
  type FieldErrors,
  hasErrors,
  type PasswordResetRequestInput,
  validatePasswordResetRequest,
} from "@/lib/auth";
import { requestPasswordReset } from "@/lib/auth-client";

export const RESET_REQUESTED_MESSAGE =
  "Falls ein Konto mit dieser E-Mail-Adresse existiert, haben wir dir einen Link zum Zurücksetzen " +
  "des Passworts geschickt. Der Link ist eine Stunde gültig.";

/**
 * Formular «Passwort vergessen». Nach dem Absenden erscheint immer dieselbe neutrale Bestätigung,
 * unabhängig davon, ob die E-Mail-Adresse registriert ist. Nur technische Fehler (Netzwerk,
 * zu viele Anfragen, Serverfehler) werden angezeigt; sie verraten nichts über die Adresse.
 */
export function ForgotPasswordForm() {
  const [errors, setErrors] = useState<FieldErrors<PasswordResetRequestInput>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input: PasswordResetRequestInput = { email: String(data.get("email") ?? "") };
    const fieldErrors = validatePasswordResetRequest(input);
    setErrors(fieldErrors);
    setFormError(null);
    if (hasErrors(fieldErrors)) {
      return;
    }

    setPending(true);
    const result = await requestPasswordReset(input);
    setPending(false);
    if (!result.ok) {
      const { status } = result.error;
      if (status === 0 || status === 429 || status >= 500) {
        setFormError(authErrorMessage(result.error));
        return;
      }
    }
    setDone(true);
  }

  if (done) {
    return (
      <div className="auth-form">
        <p role="status" className="notice">
          {RESET_REQUESTED_MESSAGE}
        </p>
        <p>
          <Link href="/login">Zurück zur Anmeldung</Link>
        </p>
      </div>
    );
  }

  return (
    <form
      className="auth-form"
      onSubmit={handleSubmit}
      noValidate
      aria-label="Passwort zurücksetzen"
    >
      {formError ? (
        <p role="alert" className="error">
          {formError}
        </p>
      ) : null}
      <FormField
        name="email"
        label="E-Mail"
        type="email"
        autoComplete="email"
        required
        maxLength={EMAIL_MAX_LENGTH}
        error={errors.email}
      />
      <button type="submit" disabled={pending}>
        {pending ? "Wird gesendet …" : "Link anfordern"}
      </button>
      <p>
        <Link href="/login">Zurück zur Anmeldung</Link>
      </p>
    </form>
  );
}
