"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";

import { FormField } from "@/components/FormField";
import {
  authErrorMessage,
  EMAIL_MAX_LENGTH,
  type FieldErrors,
  hasErrors,
  type LoginInput,
  PASSWORD_MAX_LENGTH,
  validateLogin,
} from "@/lib/auth";
import { login } from "@/lib/auth-client";

import styles from "./AuthForm.module.css";

/** Login-Formular; nach Erfolg Weiterleitung auf `next` (bereits geprüfter Pfad). */
export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors<LoginInput>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Sperre gegen Doppelabsendung (greift auch vor dem nächsten Render).
  const submitting = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) {
      return;
    }
    const data = new FormData(event.currentTarget);
    const input: LoginInput = {
      email: String(data.get("email") ?? ""),
      password: String(data.get("password") ?? ""),
    };
    const fieldErrors = validateLogin(input);
    setErrors(fieldErrors);
    setFormError(null);
    if (hasErrors(fieldErrors)) {
      return;
    }

    submitting.current = true;
    setPending(true);
    const result = await login(input);
    if (result.ok) {
      router.replace(next);
      router.refresh();
      return;
    }
    submitting.current = false;
    setPending(false);
    setFormError(authErrorMessage(result.error));
  }

  const registerHref =
    next === "/" ? "/registrieren" : `/registrieren?${new URLSearchParams({ next }).toString()}`;

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate aria-label="Anmelden">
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
      <FormField
        name="password"
        label="Passwort"
        type="password"
        autoComplete="current-password"
        required
        maxLength={PASSWORD_MAX_LENGTH}
        error={errors.password}
      />
      <button
        type="submit"
        className={`btn btn-primary ${styles.submit}`}
        disabled={pending}
        aria-busy={pending}
      >
        {pending ? "Wird angemeldet …" : "Anmelden"}
      </button>
      <div className={styles.links}>
        <p>
          <Link href="/passwort-vergessen">Passwort vergessen?</Link>
        </p>
        <p>
          Noch kein Konto? <Link href={registerHref}>Registrieren</Link>
        </p>
      </div>
    </form>
  );
}
