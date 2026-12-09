"use client";

import Link from "next/link";
import { type FormEvent, useRef, useState } from "react";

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

import styles from "./AuthForm.module.css";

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
  // Sperre gegen Doppelabsendung (greift auch vor dem nächsten Render).
  const submitting = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) {
      return;
    }
    const data = new FormData(event.currentTarget);
    const input: PasswordResetRequestInput = { email: String(data.get("email") ?? "") };
    const fieldErrors = validatePasswordResetRequest(input);
    setErrors(fieldErrors);
    setFormError(null);
    if (hasErrors(fieldErrors)) {
      return;
    }

    submitting.current = true;
    setPending(true);
    const result = await requestPasswordReset(input);
    submitting.current = false;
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
      <div className={styles.form}>
        <p role="status" className={`notice ${styles.message}`}>
          {RESET_REQUESTED_MESSAGE}
        </p>
        <div className={styles.links}>
          <p>
            <Link href="/login">Zurück zur Anmeldung</Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <form
      className={styles.form}
      onSubmit={handleSubmit}
      noValidate
      aria-label="Passwort zurücksetzen"
    >
      {formError ? (
        <p role="alert" className={`error ${styles.message}`}>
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
      <button
        type="submit"
        className={`btn btn-primary ${styles.submit}`}
        disabled={pending}
        aria-busy={pending}
      >
        {pending ? "Wird gesendet …" : "Link anfordern"}
      </button>
      <div className={styles.links}>
        <p>
          <Link href="/login">Zurück zur Anmeldung</Link>
        </p>
      </div>
    </form>
  );
}
