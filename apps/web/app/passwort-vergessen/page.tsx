import type { Metadata } from "next";

import { ForgotPasswordForm } from "@/components/ForgotPasswordForm";

export const metadata: Metadata = { title: "Passwort vergessen – MySeries" };

export default function ForgotPasswordPage() {
  return (
    <main className="auth-page">
      <h1>Passwort vergessen</h1>
      <p>
        Gib die E-Mail-Adresse deines Kontos ein. Wir schicken dir einen Link, mit dem du ein neues
        Passwort setzen kannst.
      </p>
      <ForgotPasswordForm />
    </main>
  );
}
