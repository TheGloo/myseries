/** Next-Phase des Dev-Servers (Wert von `PHASE_DEVELOPMENT_SERVER` aus `next/constants`). */
export const DEVELOPMENT_SERVER_PHASE = "phase-development-server";

export type HeaderEntry = { key: string; value: string };
export type HeaderRule = { source: string; headers: HeaderEntry[] };

/** Pfad der Passwort-Reset-Seite (Token steht beim Aufruf in der URL). */
export const PASSWORD_RESET_PATH = "/passwort-neu";

/**
 * Content-Security-Policy als statischer Header (bewusst keine Nonce-Middleware: Next.js braucht
 * dafür dynamisches Rendering aller Seiten). Inline-Skripte und -Styles von Next/React bleiben
 * deshalb über 'unsafe-inline' erlaubt.
 *
 * Bilder: Poster/Backdrops kommen von image.tmdb.org (bzw. via /_next/image von 'self').
 * Avatare sind frei wählbare https-URLs der Benutzer (API erzwingt nur https), daher `https:`.
 *
 * Dev: React/Next brauchen 'unsafe-eval' (Fehler-Overlay, Callstacks) und eine WebSocket-Verbindung
 * für Hot Reload.
 */
export function contentSecurityPolicy(dev: boolean): string {
  const directives: [string, string[]][] = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])]],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:", "https://image.tmdb.org", "https:"]],
    ["font-src", ["'self'"]],
    ["connect-src", ["'self'", ...(dev ? ["ws:", "wss:"] : [])]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["frame-ancestors", ["'none'"]],
  ];
  return directives.map(([name, values]) => `${name} ${values.join(" ")}`).join("; ");
}

/**
 * Header-Regeln für `headers()` in next.config. Bei mehreren passenden Regeln gewinnt für denselben
 * Header der spätere Eintrag – daher steht die strengere Regel für /passwort-neu am Schluss.
 */
export function securityHeaders(phase: string): HeaderRule[] {
  const dev = phase === DEVELOPMENT_SERVER_PHASE;
  return [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: contentSecurityPolicy(dev) },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    },
    {
      source: PASSWORD_RESET_PATH,
      headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
    },
  ];
}

/**
 * Effektive Header für einen konkreten Pfad (gleiche Semantik wie Next: spätere Regel überschreibt
 * frühere). Unterstützt nur die hier verwendeten Muster (`/:path*` und exakte Pfade).
 */
export function headersForPath(rules: HeaderRule[], pathname: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rule of rules) {
    const matches = rule.source === "/:path*" || rule.source === pathname;
    if (!matches) continue;
    for (const { key, value } of rule.headers) {
      result[key] = value;
    }
  }
  return result;
}
