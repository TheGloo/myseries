import type { Metadata } from "next";

import { RegisterForm } from "@/components/RegisterForm";
import { safeNextPath } from "@/lib/auth";

export const metadata: Metadata = { title: "Registrieren – MySeries" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function RegisterPage({ searchParams }: { searchParams: SearchParams }) {
  const next = safeNextPath((await searchParams).next);

  return (
    <main className="auth-page">
      <h1>Registrieren</h1>
      <RegisterForm next={next} />
    </main>
  );
}
