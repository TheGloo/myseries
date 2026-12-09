import Image from "next/image";

import { tmdbImageUrl } from "@/lib/format";

interface PosterProps {
  path: string | null;
  name: string;
  width: number;
  priority?: boolean;
}

/** Poster im Seitenverhältnis 2:3; ohne Poster wird ein Platzhalter angezeigt. */
export function Poster({ path, name, width, priority = false }: PosterProps) {
  const height = Math.round(width * 1.5);
  const src = tmdbImageUrl(path, width > 185 ? "w500" : "w185");

  if (!src) {
    return (
      <div
        role="img"
        aria-label={`Kein Poster für ${name}`}
        className="poster-placeholder"
        style={{ width, height }}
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
      className="poster"
    />
  );
}
