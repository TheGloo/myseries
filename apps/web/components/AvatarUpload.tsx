"use client";

import { useRouter } from "next/navigation";
import { type ChangeEvent, useId, useRef, useState } from "react";

import { authErrorMessage, type PublicUser } from "@/lib/auth";
import { deleteAvatar, uploadAvatar } from "@/lib/auth-client";
import {
  AVATAR_ACCEPT,
  AvatarImageError,
  avatarFileError,
  blobToBase64,
  resizeAvatar,
} from "@/lib/avatar-image";

import { Avatar } from "./Avatar";
import styles from "./AvatarUpload.module.css";

type AvatarUser = Pick<PublicUser, "displayName" | "username" | "avatarUrl">;

function uploadErrorMessage(error: { status: number; code?: string }): string {
  if (error.status === 413 || (error.status === 400 && error.code === "INVALID_IMAGE")) {
    return "Das Bild konnte nicht gespeichert werden. Bitte wähle ein PNG-, JPEG- oder WebP-Bild.";
  }
  return authErrorMessage(error);
}

/**
 * Profilbild hochladen oder entfernen. Wird sofort gespeichert (unabhängig vom Profilformular):
 * Das Bild wird im Browser zugeschnitten und verkleinert, dann an PUT /api/me/avatar geschickt.
 */
export function AvatarUpload({ user }: { user: AvatarUser }) {
  const router = useRouter();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl);
  const [pending, setPending] = useState<"upload" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Gleiche Datei erneut wählbar machen.
    event.target.value = "";
    if (!file) {
      return;
    }
    setError(null);
    setSuccess(null);
    const fileError = avatarFileError(file);
    if (fileError) {
      setError(fileError);
      return;
    }

    setPending("upload");
    try {
      const image = await blobToBase64(await resizeAvatar(file));
      const result = await uploadAvatar(image);
      if (!result.ok) {
        setError(uploadErrorMessage(result.error));
        return;
      }
      setAvatarUrl(result.data.user.avatarUrl);
      setSuccess("Profilbild gespeichert.");
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof AvatarImageError
          ? caught.message
          : "Das Bild konnte nicht verarbeitet werden.",
      );
    } finally {
      setPending(null);
    }
  }

  async function handleDelete() {
    setError(null);
    setSuccess(null);
    setPending("delete");
    const result = await deleteAvatar();
    setPending(null);
    if (!result.ok) {
      setError(authErrorMessage(result.error));
      return;
    }
    setAvatarUrl(null);
    setSuccess("Profilbild entfernt.");
    router.refresh();
  }

  return (
    <div className={styles.upload}>
      <div className={styles.row}>
        <Avatar name={user.displayName} username={user.username} src={avatarUrl} size="lg" />
        <div className={styles.controls}>
          <div className={styles.buttons}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => inputRef.current?.click()}
              disabled={pending !== null}
              aria-busy={pending === "upload" || undefined}
            >
              {pending === "upload" ? "Wird hochgeladen …" : "Bild auswählen"}
            </button>
            {avatarUrl ? (
              <button
                type="button"
                className="btn btn-text"
                onClick={handleDelete}
                disabled={pending !== null}
                aria-busy={pending === "delete" || undefined}
              >
                {pending === "delete" ? "Wird entfernt …" : "Bild entfernen"}
              </button>
            ) : null}
          </div>
          <p className={styles.hint}>
            PNG, JPEG oder WebP. Das Bild wird quadratisch zugeschnitten.
          </p>
          <input
            ref={inputRef}
            id={inputId}
            className={styles.file}
            type="file"
            accept={AVATAR_ACCEPT}
            aria-label="Profilbild auswählen"
            onChange={handleFile}
            tabIndex={-1}
          />
        </div>
      </div>
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
      {success ? (
        <p role="status" className="notice">
          {success}
        </p>
      ) : null}
    </div>
  );
}
