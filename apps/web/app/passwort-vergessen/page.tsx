import type { Metadata } from "next";

import { AuthCard } from "@/components/AuthCard";
import { ForgotPasswordForm } from "@/components/ForgotPasswordForm";

export const metadata: Metadata = { title: "Passwort vergessen – MySeries" };

export default function ForgotPasswordPage() {
  return (
    <AuthCard title="Passwort vergessen">
      <p className="muted">
        Gib die E-Mail-Adresse deines Kontos ein. Wir schicken dir einen Link, mit dem du ein neues
        Passwort setzen kannst.
      </p>
      <ForgotPasswordForm />
    </AuthCard>
  );
}
