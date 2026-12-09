"use client";

import { type FormEvent, useState } from "react";

import { FormField } from "@/components/FormField";
import {
  authErrorMessage,
  type ChangePasswordInput,
  type FieldErrors,
  hasErrors,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateChangePassword,
} from "@/lib/auth";
import { changePassword } from "@/lib/auth-client";

import formStyles from "./SettingsForm.module.css";

/** Formular «Passwort ändern» (POST /api/me/password); andere Sessions werden abgemeldet. */
export function ChangePasswordForm() {
  const [errors, setErrors] = useState<FieldErrors<ChangePasswordInput>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const input: ChangePasswordInput = {
      currentPassword: String(data.get("currentPassword") ?? ""),
      newPassword: String(data.get("newPassword") ?? ""),
      newPasswordConfirm: String(data.get("newPasswordConfirm") ?? ""),
    };
    const fieldErrors = validateChangePassword(input);
    setErrors(fieldErrors);
    setFormError(null);
    setSuccess(null);
    if (hasErrors(fieldErrors)) {
      return;
    }

    setPending(true);
    const result = await changePassword(input);
    setPending(false);
    if (result.ok) {
      form.reset();
      setSuccess("Passwort geändert. Andere Geräte wurden abgemeldet.");
      return;
    }
    if (result.error.status === 401 && result.error.code === "INVALID_CREDENTIALS") {
      setErrors({ currentPassword: "Das aktuelle Passwort ist falsch." });
      return;
    }
    setFormError(authErrorMessage(result.error));
  }

  return (
    <form
      className={formStyles.form}
      onSubmit={handleSubmit}
      noValidate
      aria-label="Passwort ändern"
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
      <FormField
        name="currentPassword"
        label="Aktuelles Passwort"
        type="password"
        autoComplete="current-password"
        required
        maxLength={PASSWORD_MAX_LENGTH}
        error={errors.currentPassword}
      />
      <FormField
        name="newPassword"
        label="Neues Passwort"
        type="password"
        autoComplete="new-password"
        required
        minLength={PASSWORD_MIN_LENGTH}
        maxLength={PASSWORD_MAX_LENGTH}
        hint={`Mindestens ${PASSWORD_MIN_LENGTH} Zeichen.`}
        error={errors.newPassword}
      />
      <FormField
        name="newPasswordConfirm"
        label="Neues Passwort bestätigen"
        type="password"
        autoComplete="new-password"
        required
        maxLength={PASSWORD_MAX_LENGTH}
        error={errors.newPasswordConfirm}
      />
      <div className={formStyles.actions}>
        <button
          type="submit"
          className={`btn btn-primary ${formStyles.submit}`}
          disabled={pending}
          aria-busy={pending || undefined}
        >
          {pending ? "Wird gespeichert …" : "Passwort ändern"}
        </button>
      </div>
    </form>
  );
}
