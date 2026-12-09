import type { Metadata } from "next";

import { LoginForm } from "@/components/LoginForm";
import { safeNextPath } from "@/lib/auth";

export const metadata: Metadata = { title: "Anmelden – MySeries" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const next = safeNextPath((await searchParams).next);

  return (
    <main className="auth-page">
      <h1>Anmelden</h1>
      <LoginForm next={next} />
    </main>
  );
}
