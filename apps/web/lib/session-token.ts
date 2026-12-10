import { apiBaseUrl } from "@/lib/api";
import { type PublicUser, SESSION_COOKIE_NAME } from "@/lib/auth";
import { serverClientIpHeaders } from "@/lib/client-ip-headers";

/**
 * Fragt GET /auth/me mit dem übergebenen Session-Token ab (ohne Cookie-Zugriff, daher auch im
 * Proxy nutzbar; der Proxy muss `clientIpHeaders` immer übergeben, damit kein `headers()`
 * aufgerufen wird). Liefert den Benutzer, `null` bei ungültiger Session (401) und `undefined`,
 * wenn die API nicht erreichbar ist oder unerwartet antwortet.
 *
 * `clientIpHeaders` (Client-IP und Proxy-Secret, siehe lib/client-ip-headers.ts) übergibt der
 * Proxy aus dem eingehenden Request; ohne Angabe werden sie aus `headers()` ermittelt.
 */
export async function fetchUserForToken(
  token: string,
  clientIpHeaders?: Record<string, string>,
): Promise<PublicUser | null | undefined> {
  const ipHeaders = clientIpHeaders ?? (await serverClientIpHeaders());
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}/auth/me`, {
      headers: {
        ...ipHeaders,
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
