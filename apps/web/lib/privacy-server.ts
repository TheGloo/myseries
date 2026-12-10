import { cookies } from "next/headers";

import { apiBaseUrl } from "@/lib/api";
import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { serverClientIpHeaders } from "@/lib/client-ip-headers";
import { parsePrivacy, type PrivacySettings } from "@/lib/privacy";

/**
 * Lädt GET /me/privacy für Server Components mit dem weitergereichten Session-Cookie.
 * Liefert die Einstellungen, `null` ohne Cookie oder bei ungültiger Session (401) und
 * `undefined`, wenn die API nicht erreichbar ist oder unerwartet antwortet.
 */
export async function getPrivacySettings(): Promise<PrivacySettings | null | undefined> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }
  const ipHeaders = await serverClientIpHeaders();
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}/me/privacy`, {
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
    return parsePrivacy(await response.json());
  } catch {
    return undefined;
  }
}
