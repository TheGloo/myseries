import type { NextConfig } from "next";

import { apiBaseUrl } from "./lib/api";

const nextConfig: NextConfig = {
  // Der Browser spricht die API ausschliesslich über /api/... an (gleiche Origin, Session-Cookie
  // wird mitgesendet). API_URL ist nur serverseitig bekannt und wird beim Build ausgewertet.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiBaseUrl()}/:path*` }];
  },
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

export default nextConfig;
