"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { logout } from "@/lib/auth-client";

import styles from "./LogoutButton.module.css";

/** Meldet ab (POST /api/auth/logout) und leitet danach auf /login weiter. */
export function LogoutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleClick() {
    setPending(true);
    setFailed(false);
    const result = await logout();
    if (result.ok) {
      router.replace("/login");
      router.refresh();
      return;
    }
    setPending(false);
    setFailed(true);
  }

  return (
    <span className={styles.wrapper}>
      <button
        type="button"
        className={`btn btn-secondary ${styles.button}`}
        onClick={handleClick}
        disabled={pending}
        aria-busy={pending || undefined}
      >
        {pending ? "Wird abgemeldet …" : "Abmelden"}
      </button>
      {failed ? (
        <span role="alert" className={`error ${styles.error}`}>
          Abmelden fehlgeschlagen
        </span>
      ) : null}
    </span>
  );
}
