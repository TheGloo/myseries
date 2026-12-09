"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = readInput(event.currentTarget);
    const fieldErrors = validateRegister(input);
    setErrors(fieldErrors);
    setFormError(null);
    if (hasErrors(fieldErrors)) {
      return;
    }

    setPending(true);
    const result = await register(input);
    if (result.ok) {
      router.replace(next);
      router.refresh();
      return;
    }
    setPending(false);
    setFormError(authErrorMessage(result.error));
  }

  const loginHref = next === "/" ? "/login" : `/login?${new URLSearchParams({ next }).toString()}`;

  return (
    <form className="auth-form" onSubmit={handleSubmit} noValidate aria-label="Registrieren">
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
      <button type="submit" disabled={pending}>
        {pending ? "Wird registriert …" : "Registrieren"}
      </button>
      <p>
        Schon ein Konto? <Link href={loginHref}>Anmelden</Link>
      </p>
    </form>
  );
}
