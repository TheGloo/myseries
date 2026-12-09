import type { Metadata } from "next";

import { AuthCard } from "@/components/AuthCard";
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
    <AuthCard title="Neues Passwort setzen">
      <ResetPasswordForm token={token} />
    </AuthCard>
  );
}
