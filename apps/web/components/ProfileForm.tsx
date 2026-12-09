"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import { FormField } from "@/components/FormField";
import {
  authErrorMessage,
  AVATAR_URL_MAX_LENGTH,
  DISPLAY_NAME_MAX_LENGTH,
  type FieldErrors,
  hasErrors,
  isHttpsUrl,
  type ProfileInput,
  type PublicUser,
  validateProfile,
} from "@/lib/auth";
import { updateProfile } from "@/lib/auth-client";

import formStyles from "./SettingsForm.module.css";
import styles from "./ProfileForm.module.css";

type ProfileUser = Pick<PublicUser, "displayName" | "username" | "avatarUrl">;

/** Formular «Profil bearbeiten» (PATCH /api/me/profile). */
export function ProfileForm({ user }: { user: ProfileUser }) {
  const router = useRouter();
  const [errors, setErrors] = useState<FieldErrors<ProfileInput>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl ?? "");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input: ProfileInput = {
      displayName: String(data.get("displayName") ?? ""),
      username: String(data.get("username") ?? ""),
      avatarUrl: String(data.get("avatarUrl") ?? ""),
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

  const trimmedAvatarUrl = avatarUrl.trim();
  const showPreview = trimmedAvatarUrl.length > 0 && isHttpsUrl(trimmedAvatarUrl);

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
      <FormField
        name="avatarUrl"
        label="Avatar-URL"
        type="url"
        inputMode="url"
        maxLength={AVATAR_URL_MAX_LENGTH}
        value={avatarUrl}
        onChange={(event) => setAvatarUrl(event.target.value)}
        hint="Optional. Nur https-Adressen; leer lassen, um den Avatar zu entfernen."
        error={errors.avatarUrl}
      />
      {showPreview ? (
        // Externe Bild-URL des Benutzers: bewusst kein next/image (keine Domain-Freigabe nötig).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={styles.avatarPreview}
          src={trimmedAvatarUrl}
          alt="Vorschau des Avatars"
          width={96}
          height={96}
          referrerPolicy="no-referrer"
        />
      ) : null}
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
