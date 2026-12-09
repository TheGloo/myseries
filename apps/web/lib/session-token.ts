import { apiBaseUrl } from "@/lib/api";
import { type PublicUser, SESSION_COOKIE_NAME } from "@/lib/auth";

/**
 * Fragt GET /auth/me mit dem übergebenen Session-Token ab (ohne next/headers, daher auch im
 * Proxy nutzbar). Liefert den Benutzer, `null` bei ungültiger Session (401) und `undefined`,
 * wenn die API nicht erreichbar ist oder unerwartet antwortet.
 */
export async function fetchUserForToken(token: string): Promise<PublicUser | null | undefined> {
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}/auth/me`, {
      headers: {
        accept: "application/json",
        cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      },
      cache: "no-store",
    });
  } catch {
    return undefined;
  }
  if (response.status === 401) {
    return null;
  }
  if (!response.ok) {
    return undefined;
  }
  try {
    const body = (await response.json()) as { user?: PublicUser };
    return body.user ?? undefined;
  } catch {
    return undefined;
  }
}
