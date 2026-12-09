import { type NextRequest, NextResponse } from "next/server";

import {
  isGuestOnlyPath,
  isProtectedPath,
  loginUrlFor,
  SESSION_COOKIE_NAME,
  safeNextPath,
} from "@/lib/auth";
import { fetchUserForToken } from "@/lib/session-token";

/**
 * Routenschutz (Next.js-Proxy, früher «Middleware»):
 * - Geschützte Pfade ohne Session-Cookie → /login?next=<Pfad>.
 * - /login und /registrieren mit gültiger Session → `next` (falls sicher) bzw. Startseite.
 *   Ein ungültiges/abgelaufenes Cookie wird dabei gelöscht, damit der Login erreichbar bleibt.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  if (isProtectedPath(pathname) && !token) {
    return NextResponse.redirect(new URL(loginUrlFor(`${pathname}${search}`), request.url));
  }

  if (isGuestOnlyPath(pathname) && token) {
    const user = await fetchUserForToken(token);
    if (user) {
      const next = safeNextPath(request.nextUrl.searchParams.get("next"));
      return NextResponse.redirect(new URL(next, request.url));
    }
    if (user === null) {
      const response = NextResponse.next();
      response.cookies.delete(SESSION_COOKIE_NAME);
      return response;
    }
  }

  return NextResponse.next();
}

export const config = {
  // Alle Seiten ausser API-Proxy, Next-Interna und Dateien mit Endung. Welche Pfade geschützt
  // bzw. nur für Gäste sind, steht in PROTECTED_PATHS und GUEST_ONLY_PATHS (lib/auth.ts).
  matcher: ["/((?!api/|_next/|.*\\.[^/]*$).*)"],
};
