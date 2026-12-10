import type { NextConfig } from "next";

import { apiRewrites } from "./lib/api-rewrite";
import { securityHeaders } from "./lib/security-headers";

export default function nextConfig(phase: string): NextConfig {
  // API_URL wird hier, beim Laden der Config, ausgewertet: Ein Produktions-Build ohne API_URL
  // bricht sofort mit klarer Meldung ab (siehe lib/api-rewrite.ts).
  const rewrites = apiRewrites(phase, process.env);
  const headers = securityHeaders(phase);
  return {
    // Der Browser spricht die API ausschliesslich über /api/... an (gleiche Origin, Session-Cookie
    // wird mitgesendet). API_URL ist nur serverseitig bekannt und wird beim Build ausgewertet.
    async rewrites() {
      return rewrites;
    },
    // Security-Header inkl. CSP für alle Seiten, strengere Referrer-Policy für /passwort-neu
    // (siehe lib/security-headers.ts).
    async headers() {
      return headers;
    },
    // Die frühere Suchseite /search gibt es nicht mehr, die Suche ist Teil der Startseite.
    // Alte Links und Lesezeichen landen dort, ?q= und ?page= werden automatisch übernommen.
    async redirects() {
      return [{ source: "/search", destination: "/", permanent: true }];
    },
    poweredByHeader: false,
    reactStrictMode: true,
    // Keine automatisch generierten AGENTS.md-Dateien im Repo.
    agentRules: false,
    experimental: {
      agentUpgrade: false,
    },
    images: {
      // Poster und Backdrops kommen ausschliesslich vom TMDB-Bild-CDN.
      remotePatterns: [{ protocol: "https", hostname: "image.tmdb.org", pathname: "/t/p/**" }],
    },
  };
}
