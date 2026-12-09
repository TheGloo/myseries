"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";

import { FormField } from "@/components/FormField";
import {
  authErrorMessage,
  DISPLAY_NAME_MAX_LENGTH,
  EMAIL_MAX_LENGTH,
  type FieldErrors,
  hasErrors,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type RegisterInput,
  validateRegister,
} from "@/lib/auth";
import { register } from "@/lib/auth-client";

import styles from "./AuthForm.module.css";

function readInput(form: HTMLFormElement): RegisterInput {
  const data = new FormData(form);
  const text = (key: string) => String(data.get(key) ?? "");
  return {
    email: text("email"),
    password: text("password"),
    username: text("username"),
    displayName: text("displayName"),
  };
}

/** Registrierungsformular; nach Erfolg Weiterleitung auf `next` (bereits geprüfter Pfad). */
export function RegisterForm({ next }: { next: string }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors<RegisterInput>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Sperre gegen Doppelabsendung (greift auch vor dem nächsten Render).
  const submitting = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) {
      return;
    }
    const input = readInput(event.currentTarget);
    const fieldErrors = validateRegister(input);
    setErrors(fieldErrors);
    setFormError(null);
    if (hasErrors(fieldErrors)) {
      return;
    }

    submitting.current = true;
    setPending(true);
    const result = await register(input);
    if (result.ok) {
      router.replace(next);
      router.refresh();
      return;
    }
    submitting.current = false;
    setPending(false);
    setFormError(authErrorMessage(result.error));
  }

  const loginHref = next === "/" ? "/login" : `/login?${new URLSearchParams({ next }).toString()}`;

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate aria-label="Registrieren">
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
        autoComplete="new-password"
        required
        minLength={PASSWORD_MIN_LENGTH}
        maxLength={PASSWORD_MAX_LENGTH}
        hint={`Mindestens ${PASSWORD_MIN_LENGTH} Zeichen.`}
        error={errors.password}
      />
      <FormField
        name="username"
        label="Benutzername"
        autoComplete="username"
        required
        maxLength={30}
        hint="3–30 Zeichen: Kleinbuchstaben, Ziffern und Unterstrich."
        error={errors.username}
      />
      <FormField
        name="displayName"
        label="Anzeigename (optional)"
        autoComplete="nickname"
        maxLength={DISPLAY_NAME_MAX_LENGTH}
        hint="Wird anderen angezeigt. Ohne Angabe wird der Benutzername verwendet."
        error={errors.displayName}
      />
      <button
        type="submit"
        className={`btn btn-primary ${styles.submit}`}
        disabled={pending}
        aria-busy={pending}
      >
        {pending ? "Wird registriert …" : "Registrieren"}
      </button>
      <div className={styles.links}>
        <p>
          Schon ein Konto? <Link href={loginHref}>Anmelden</Link>
        </p>
      </div>
    </form>
  );
}
