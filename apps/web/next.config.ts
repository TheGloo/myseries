import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
