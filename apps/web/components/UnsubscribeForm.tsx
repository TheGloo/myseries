"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";

import { unsubscribeAlertEmails } from "@/lib/alerts";

import styles from "./UnsubscribeForm.module.css";

type State = "idle" | "pending" | "done" | "invalid" | "error";

function InvalidLinkNotice() {
  return (
    <div role="alert" className="error">
      <p>Der Abmeldelink ist ungültig.</p>
      <p>
        Du kannst E-Mail-Benachrichtigungen auch in den{" "}
        <Link href="/einstellungen/benachrichtigungen">Einstellungen</Link> ausschalten.
      </p>
    </div>
  );
}

/**
 * Bestätigung zum Abbestellen der Alert-Mails. Abgemeldet wird erst per Button (POST), nie beim
 * Öffnen des Links: Link-Vorschauen und Mail-Scanner rufen Links per GET auf.
 */
export function UnsubscribeForm({ token }: { token: string | null }) {
  const [state, setState] = useState<State>("idle");

  if (!token || state === "invalid") {
    return <InvalidLinkNotice />;
  }

  if (state === "done") {
    return (
      <div className={styles.form}>
        <p role="status" className="notice">
          Du erhältst keine E-Mail-Benachrichtigungen mehr. In der App siehst du neue Inhalte
          weiterhin.
        </p>
        <p>
          Wieder einschalten kannst du sie jederzeit in den{" "}
          <Link href="/einstellungen/benachrichtigungen">Einstellungen</Link>.
        </p>
      </div>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) {
      return;
    }
    setState("pending");
    const result = await unsubscribeAlertEmails(token);
    if (result.ok) {
      setState("done");
    } else if (result.error.status === 400) {
      setState("invalid");
    } else {
      setState("error");
    }
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit} aria-label="E-Mails abbestellen">
      {state === "error" ? (
        <p role="alert" className="error">
          Das hat nicht geklappt. Bitte versuche es später erneut.
        </p>
      ) : null}
      <p>Möchtest du keine E-Mail-Benachrichtigungen von MySeries mehr erhalten?</p>
      <button type="submit" className="btn btn-primary" disabled={state === "pending"}>
        {state === "pending" ? "Wird abbestellt …" : "E-Mails abbestellen"}
      </button>
    </form>
  );
}
