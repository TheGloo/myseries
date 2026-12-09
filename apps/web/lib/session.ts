import { cookies } from "next/headers";
import { cache } from "react";

import { type PublicUser, SESSION_COOKIE_NAME } from "@/lib/auth";
import { fetchUserForToken } from "@/lib/session-token";

/**
 * Liefert den eingeloggten Benutzer (oder `null`) für Server Components: ruft GET /auth/me mit
 * dem weitergereichten Session-Cookie auf. Ohne Cookie erfolgt kein API-Aufruf; das Ergebnis
 * wird pro Request zwischengespeichert.
 */
export const getCurrentUser = cache(async (): Promise<PublicUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }
  return (await fetchUserForToken(token)) ?? null;
});
