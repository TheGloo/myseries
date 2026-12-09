"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { FormField } from "@/components/FormField";
import {
  authErrorMessage,
  type FieldErrors,
  hasErrors,
  type NewPasswordInput,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateNewPassword,
} from "@/lib/auth";
import { confirmPasswordReset } from "@/lib/auth-client";

import styles from "./AuthForm.module.css";

/** Ziel nach erfolgreichem Reset: Login mit Erfolgsmeldung. */
export const RESET_SUCCESS_PATH = "/login?passwort=neu";

function InvalidTokenNotice() {
  return (
    <div role="alert" className={`error ${styles.message}`}>
      <p>Der Link ist ungültig oder abgelaufen.</p>
      <p>
        <Link href="/passwort-vergessen">Neuen Link anfordern</Link>
      </p>
    </div>
  );
}

/**
 * Entfernt den Query-Parameter `token` aus der Adresszeile (ohne Navigation), damit er weder in
 * Verlauf/Lesezeichen noch beim Teilen der URL weitergegeben wird. Andere Parameter bleiben.
 */
export function stripTokenFromUrl(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("token")) {
    return;
  }
  url.searchParams.delete("token");
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

/** Formular «Neues Passwort setzen» für den Token aus dem Reset-Link. */
export function ResetPasswordForm({ token: initialToken }: { token: string | null }) {
  const router = useRouter();
  // Token beim Laden in den State übernehmen; danach wird er aus der URL entfernt.
  const [token] = useState(initialToken);
  const [errors, setErrors] = useState<FieldErrors<NewPasswordInput>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [invalidToken, setInvalidToken] = useState(false);
  const [pending, setPending] = useState(false);
  // Sperre gegen Doppelabsendung (greift auch vor dem nächsten Render).
  const submitting = useRef(false);

  useEffect(() => {
    stripTokenFromUrl();
  }, []);

  if (!token || invalidToken) {
    return <InvalidTokenNotice />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) {
      return;
    }
    if (submitting.current) {
      return;
    }
    const data = new FormData(event.currentTarget);
    const input: NewPasswordInput = {
      password: String(data.get("password") ?? ""),
      passwordConfirm: String(data.get("passwordConfirm") ?? ""),
    };
    const fieldErrors = validateNewPassword(input);
    setErrors(fieldErrors);
    setFormError(null);
    if (hasErrors(fieldErrors)) {
      return;
    }

    submitting.current = true;
    setPending(true);
    const result = await confirmPasswordReset(token, input.password);
    if (result.ok) {
      router.replace(RESET_SUCCESS_PATH);
      return;
    }
    submitting.current = false;
    setPending(false);
    if (result.error.status === 400 && result.error.code === "INVALID_TOKEN") {
      setInvalidToken(true);
      return;
    }
    setFormError(authErrorMessage(result.error));
  }

  return (
    <form
      className={styles.form}
      onSubmit={handleSubmit}
      noValidate
      aria-label="Neues Passwort setzen"
    >
      {formError ? (
        <p role="alert" className={`error ${styles.message}`}>
          {formError}
        </p>
      ) : null}
      <FormField
        name="password"
        label="Neues Passwort"
        type="password"
        autoComplete="new-password"
        required
        minLength={PASSWORD_MIN_LENGTH}
        maxLength={PASSWORD_MAX_LENGTH}
        hint={`Mindestens ${PASSWORD_MIN_LENGTH} Zeichen.`}
        error={errors.password}
      />
      <FormField
        name="passwordConfirm"
        label="Passwort bestätigen"
        type="password"
        autoComplete="new-password"
        required
        maxLength={PASSWORD_MAX_LENGTH}
        error={errors.passwordConfirm}
      />
      <button
        type="submit"
        className={`btn btn-primary ${styles.submit}`}
        disabled={pending}
        aria-busy={pending}
      >
        {pending ? "Wird gespeichert …" : "Passwort speichern"}
      </button>
    </form>
  );
}
