import type { Metadata } from "next";

import { ResetPasswordForm } from "@/components/ResetPasswordForm";

export const metadata: Metadata = {
  title: "Neues Passwort – MySeries",
  // Der Token steht in der URL: Seite nicht indexieren und keinen Referrer weitergeben.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function NewPasswordPage({ searchParams }: { searchParams: SearchParams }) {
  const raw = (await searchParams).token;
  const token = typeof raw === "string" && raw.length > 0 && raw.length <= 200 ? raw : null;

  return (
    <main className="auth-page">
      <h1>Neues Passwort setzen</h1>
      <ResetPasswordForm token={token} />
    </main>
  );
}
