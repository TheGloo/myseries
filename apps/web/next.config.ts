import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Keine automatisch generierten AGENTS.md-Dateien im Repo.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
