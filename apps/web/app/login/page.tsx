import type { Metadata } from "next";

import { LoginForm } from "@/components/LoginForm";
import { safeNextPath } from "@/lib/auth";

export const metadata: Metadata = { title: "Anmelden – MySeries" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  const passwordReset = params.passwort === "neu";

  return (
    <main className="auth-page">
      <h1>Anmelden</h1>
      {passwordReset ? (
        <p role="status" className="notice">
          Dein Passwort wurde geändert. Bitte melde dich mit dem neuen Passwort an.
        </p>
      ) : null}
      <LoginForm next={next} />
    </main>
  );
}
