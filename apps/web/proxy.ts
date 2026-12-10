import { type NextRequest, NextResponse } from "next/server";

import {
  isGuestOnlyPath,
  isProtectedPath,
  loginUrlFor,
  SESSION_COOKIE_NAME,
  safeNextPath,
} from "@/lib/auth";
import {
  applyClientIpHeaders,
  CLIENT_IP_HEADER,
  PROXY_SECRET_HEADER,
} from "@/lib/client-ip-headers";
import { fetchUserForToken } from "@/lib/session-token";

/**
 * Next.js-Proxy (früher «Middleware»):
 * - Für alle Requests: vom Browser gesendete `x-myseries-client-ip` und `x-myseries-proxy-secret`
 *   werden entfernt und, wenn `PROXY_SECRET` gesetzt ist, mit der Client-IP neu gesetzt
 *   (lib/client-ip-headers.ts). Über den Rewrite `/api/*` erreichen sie so die API.
 * - `/api/...`: nur Header setzen und durchreichen, kein Routenschutz.
 * - Geschützte Pfade ohne Session-Cookie → /login?next=<Pfad>.
 * - /login und /registrieren mit gültiger Session → `next` (falls sicher) bzw. Startseite.
 *   Ein ungültiges/abgelaufenes Cookie wird dabei gelöscht, damit der Login erreichbar bleibt.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const requestHeaders = new Headers(request.headers);
  applyClientIpHeaders(requestHeaders);
  const next = () => NextResponse.next({ request: { headers: requestHeaders } });

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  if (isProtectedPath(pathname) && !token) {
    return NextResponse.redirect(new URL(loginUrlFor(`${pathname}${search}`), request.url));
  }

  if (isGuestOnlyPath(pathname) && token) {
    const user = await fetchUserForToken(token, ipHeadersOf(requestHeaders));
    if (user) {
      const nextPath = safeNextPath(request.nextUrl.searchParams.get("next"));
      return NextResponse.redirect(new URL(nextPath, request.url));
    }
    if (user === null) {
      const response = next();
      response.cookies.delete(SESSION_COOKIE_NAME);
      return response;
    }
  }

  return next();
}

/** Die bereits bereinigten bzw. gesetzten Client-IP-Header für eigene API-Aufrufe des Proxys. */
function ipHeadersOf(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  for (const name of [CLIENT_IP_HEADER, PROXY_SECRET_HEADER]) {
    const value = headers.get(name);
    if (value !== null) {
      result[name] = value;
    }
  }
  return result;
}

export const config = {
  // `/api/...` (nur Header für die API, siehe oben) sowie alle Seiten ausser Next-Interna und
  // Dateien mit Endung. Welche Pfade geschützt bzw. nur für Gäste sind, steht in PROTECTED_PATHS
  // und GUEST_ONLY_PATHS (lib/auth.ts).
  matcher: ["/api/:path*", "/((?!api/|_next/|.*\\.[^/]*$).*)"],
};
