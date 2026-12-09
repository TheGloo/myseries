/** Next-Phase des Produktions-Builds (Wert von `PHASE_PRODUCTION_BUILD` aus `next/constants`). */
export const PRODUCTION_BUILD_PHASE = "phase-production-build";

/**
 * Rewrites für next.config: Der Browser spricht die API ausschliesslich über `/api/...` an, Next
 * leitet auf `${API_URL}/...` weiter (gleiche Origin, das Session-Cookie bleibt first-party).
 *
 * Rewrites werden beim Build ausgewertet. Im Produktions-Build ist `API_URL` daher Pflicht, sonst
 * würde still auf localhost weitergeleitet. In Dev und Tests gilt der Default `http://localhost:3001`.
 */
export function apiRewrites(
  phase: string,
  env: Record<string, string | undefined>,
): { source: string; destination: string }[] {
  const raw = env.API_URL?.trim();
  if (!raw) {
    if (phase === PRODUCTION_BUILD_PHASE) {
      throw new Error(
        "API_URL fehlt: Für den Produktions-Build von @myseries/web muss API_URL auf die öffentliche " +
          "URL der API gesetzt sein (z. B. API_URL=https://api.example.com), sonst zeigt der Rewrite " +
          "/api/* ins Leere.",
      );
    }
    return [{ source: "/api/:path*", destination: "http://localhost:3001/:path*" }];
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`API_URL ist keine gültige URL: ${raw}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`API_URL muss mit http:// oder https:// beginnen: ${raw}`);
  }
  const base = raw.replace(/\/+$/, "");
  return [{ source: "/api/:path*", destination: `${base}/:path*` }];
}
