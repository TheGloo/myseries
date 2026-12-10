import type { Metadata } from "next";

import { AuthCard } from "@/components/AuthCard";
import authFormStyles from "@/components/AuthForm.module.css";
import { LoginForm } from "@/components/LoginForm";
import { safeNextPath } from "@/lib/auth";

export const metadata: Metadata = { title: "Anmelden – MySeries" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  const passwordReset = params.passwort === "neu";
  const accountDeleted = params.konto === "geloescht";

  return (
    <AuthCard title="Anmelden">
      {passwordReset ? (
        <p role="status" className={`notice ${authFormStyles.message}`}>
          Dein Passwort wurde geändert. Bitte melde dich mit dem neuen Passwort an.
        </p>
      ) : null}
      {accountDeleted ? (
        <p role="status" className={`notice ${authFormStyles.message}`}>
          Dein Konto und alle zugehörigen Daten wurden gelöscht.
        </p>
      ) : null}
      <LoginForm next={next} />
    </AuthCard>
  );
}
