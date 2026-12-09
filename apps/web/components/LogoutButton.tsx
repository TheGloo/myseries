"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { logout } from "@/lib/auth-client";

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
    <>
      <button type="button" className="logout-button" onClick={handleClick} disabled={pending}>
        Abmelden
      </button>
      {failed ? (
        <span role="alert" className="logout-error">
          Abmelden fehlgeschlagen
        </span>
      ) : null}
    </>
  );
}
