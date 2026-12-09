import type { Metadata } from "next";

import { UnsubscribeForm } from "@/components/UnsubscribeForm";

import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "E-Mails abbestellen – MySeries",
  // Der Token steht in der URL: Seite nicht indexieren und keinen Referrer weitergeben.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Ziel des Abmeldelinks aus Alert-Mails; abgemeldet wird erst nach Bestätigung per Button. */
export default async function UnsubscribePage({ searchParams }: { searchParams: SearchParams }) {
  const raw = (await searchParams).token;
  const token = typeof raw === "string" && raw.length > 0 && raw.length <= 200 ? raw : null;

  return (
    <main className={styles.page}>
      <h1>E-Mail-Benachrichtigungen abbestellen</h1>
      <UnsubscribeForm token={token} />
    </main>
  );
}
