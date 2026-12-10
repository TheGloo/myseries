"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import { FormField } from "@/components/FormField";
import {
  authErrorMessage,
  DISPLAY_NAME_MAX_LENGTH,
  type FieldErrors,
  hasErrors,
  type ProfileInput,
  type PublicUser,
  validateProfile,
} from "@/lib/auth";
import { updateProfile } from "@/lib/auth-client";

import formStyles from "./SettingsForm.module.css";

type ProfileUser = Pick<PublicUser, "displayName" | "username">;

/** Formular «Profil bearbeiten» (PATCH /api/me/profile). */
export function ProfileForm({ user }: { user: ProfileUser }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors<ProfileInput>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input: ProfileInput = {
      displayName: String(data.get("displayName") ?? ""),
      username: String(data.get("username") ?? ""),
    };
    const fieldErrors = validateProfile(input);
    setErrors(fieldErrors);
    setFormError(null);
    setSuccess(null);
    if (hasErrors(fieldErrors)) {
      return;
    }

    setPending(true);
    const result = await updateProfile(input);
    setPending(false);
    if (result.ok) {
      setSuccess("Profil gespeichert.");
      // Server Components (Navigation, Profilkopf) mit den neuen Daten neu rendern.
      router.refresh();
      return;
    }
    if (result.error.status === 409) {
      setErrors({ username: authErrorMessage({ status: 409, code: "USERNAME_TAKEN" }) });
      return;
    }
    setFormError(authErrorMessage(result.error));
  }

  return (
    <form
      className={formStyles.form}
      onSubmit={handleSubmit}
      noValidate
      aria-label="Profil bearbeiten"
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
        name="displayName"
        label="Anzeigename"
        autoComplete="nickname"
        required
        maxLength={DISPLAY_NAME_MAX_LENGTH}
        defaultValue={user.displayName}
        error={errors.displayName}
      />
      <FormField
        name="username"
        label="Benutzername"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
        maxLength={30}
        defaultValue={user.username}
        hint="3–30 Zeichen: Kleinbuchstaben, Ziffern und Unterstrich."
        error={errors.username}
      />
      <div className={formStyles.actions}>
        <button
          type="submit"
          className={`btn btn-primary ${formStyles.submit}`}
          disabled={pending}
          aria-busy={pending || undefined}
        >
          {pending ? "Wird gespeichert …" : "Profil speichern"}
        </button>
      </div>
    </form>
  );
}
