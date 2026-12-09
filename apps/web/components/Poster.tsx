import Image from "next/image";

import { tmdbImageUrl } from "@/lib/format";

import styles from "./Poster.module.css";

interface PosterProps {
  path: string | null;
  name: string;
  width: number;
  priority?: boolean;
}

/**
 * Einzelnes Poster im Seitenverhältnis 2:3 (wie im PosterGrid); ohne Poster wird ein Platzhalter
 * in `surface-2` angezeigt. `width` ist die Höchstbreite, auf schmalen Bildschirmen schrumpft das
 * Poster mit.
 */
export function Poster({ path, name, width, priority = false }: PosterProps) {
  const height = Math.round(width * 1.5);
  const src = tmdbImageUrl(path, width > 185 ? "w500" : "w185");

  if (!src) {
    return (
      <div
        role="img"
        aria-label={`Kein Poster für ${name}`}
        className={styles.placeholder}
        style={{ width }}
      >
        Kein Poster
      </div>
    );
  }

  return (
    <Image
      src={src}
      alt={`Poster von ${name}`}
      width={width}
      height={height}
      priority={priority}
      className={styles.poster}
    />
  );
}
