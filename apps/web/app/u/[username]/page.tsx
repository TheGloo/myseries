import type { Metadata } from "next";

import { UserProfile } from "@/components/UserProfile";
import { getCurrentUser } from "@/lib/session";

import styles from "./page.module.css";

interface ProfileRouteProps {
  params: Promise<{ username: string }>;
}

/** Pfadsegment dekodieren; ungültige Kodierung bleibt unverändert (die API liefert dann 404). */
function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function generateMetadata({ params }: ProfileRouteProps): Promise<Metadata> {
  const { username } = await params;
  return { title: `@${decodeSegment(username)} – MySeries` };
}

/**
 * Profilseite (nicht in PROTECTED_PATHS): Anonyme Besucher sehen nur, was der User für «Alle»
 * freigegeben hat, sonst liefert die API 404. Die Daten lädt die Client-Komponente über
 * `/api/users/...` mit dem Session-Cookie.
 */
export default async function UserProfileRoute({ params }: ProfileRouteProps) {
  const { username } = await params;
  const user = await getCurrentUser();

  return (
    <main className={styles.page}>
      <UserProfile username={decodeSegment(username)} viewerUsername={user?.username ?? null} />
    </main>
  );
}
