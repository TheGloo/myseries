import type { Metadata } from "next";

import { AuthCard } from "@/components/AuthCard";
import { RegisterForm } from "@/components/RegisterForm";
import { safeNextPath } from "@/lib/auth";

export const metadata: Metadata = { title: "Registrieren – MySeries" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function RegisterPage({ searchParams }: { searchParams: SearchParams }) {
  const next = safeNextPath((await searchParams).next);

  return (
    <AuthCard title="Registrieren">
      <RegisterForm next={next} />
    </AuthCard>
  );
}
