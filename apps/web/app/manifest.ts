import type { MetadataRoute } from "next";

import { APP_BACKGROUND } from "@/lib/app-meta";

/**
 * Web-App-Manifest (`/manifest.webmanifest`): Damit lässt sich MySeries auf dem Handy bzw. am
 * Desktop wie eine App installieren (Homescreen, eigenes Fenster ohne Browserleiste). Die Icons
 * liegen in `public/icons/`; `app/icon.svg` (Favicon) und `app/apple-icon.png` (iOS) bindet Next.js
 * selbst ein. Bewusst ohne Service Worker: Seiten mit Login-Daten sollen nicht offline im Cache
 * landen.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "MySeries",
    short_name: "MySeries",
    description:
      "Watchlists für Filme und Serien, Alerts bei neuem Content und Profile von Freunden.",
    lang: "de",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: APP_BACKGROUND,
    theme_color: APP_BACKGROUND,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
