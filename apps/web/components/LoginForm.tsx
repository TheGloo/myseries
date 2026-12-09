"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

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

/** Login-Formular; nach Erfolg Weiterleitung auf `next` (bereits geprüfter Pfad). */
export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors<LoginInput>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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

    setPending(true);
    const result = await login(input);
    if (result.ok) {
      router.replace(next);
      router.refresh();
      return;
    }
    setPending(false);
    setFormError(authErrorMessage(result.error));
  }

  const registerHref =
    next === "/" ? "/registrieren" : `/registrieren?${new URLSearchParams({ next }).toString()}`;

  return (
    <form className="auth-form" onSubmit={handleSubmit} noValidate aria-label="Anmelden">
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
        autoComplete="current-password"
        required
        maxLength={PASSWORD_MAX_LENGTH}
        error={errors.password}
      />
      <button type="submit" disabled={pending}>
        {pending ? "Wird angemeldet …" : "Anmelden"}
      </button>
      <p>
        <Link href="/passwort-vergessen">Passwort vergessen?</Link>
      </p>
      <p>
        Noch kein Konto? <Link href={registerHref}>Registrieren</Link>
      </p>
    </form>
  );
}
