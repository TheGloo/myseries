import { isAvatarSrc } from "@/lib/auth";

import styles from "./Avatar.module.css";

export type AvatarSize = "sm" | "md" | "lg";

interface AvatarProps {
  /** Anzeigename (für Initialen und Alt-Text). */
  name: string;
  /** Benutzername (Fallback für die Initialen, wenn der Anzeigename leer ist). */
  username: string;
  /** Hochgeladenes Bild (/api/avatars/…) oder https-URL; sonst erscheinen die Initialen. */
  src?: string | null;
  size?: AvatarSize;
  /**
   * `true`, wenn der Name direkt daneben steht: Das Bild bekommt dann `alt=""`, damit
   * Screenreader den Namen nicht doppelt vorlesen. Die Initialen sind immer `aria-hidden`.
   */
  decorative?: boolean;
  className?: string;
}

const PIXELS: Record<AvatarSize, number> = { sm: 32, md: 48, lg: 96 };

/** Initialen: erste Buchstaben von bis zu zwei Wörtern des Namens, sonst zwei Zeichen des Benutzernamens. */
export function avatarInitials(name: string, username: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const fromName = words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("");
  const initials = fromName || Array.from(username.trim()).slice(0, 2).join("");
  return (initials || "?").toUpperCase();
}

/** Runder Avatar: Bild (hochgeladen oder https) oder Initialen auf Primärfarbe. */
export function Avatar({
  name,
  username,
  src,
  size = "md",
  decorative = false,
  className,
}: AvatarProps) {
  const classes = [styles.avatar, styles[size], className].filter(Boolean).join(" ");
  const url = src?.trim() ?? "";
  if (url && isAvatarSrc(url)) {
    const pixels = PIXELS[size];
    return (
      // Bild des Benutzers: bewusst kein next/image (eigene Versionierung, keine Domain-Freigabe).
      // eslint-disable-next-line @next/next/no-img-element
      <img
        className={classes}
        src={url}
        alt={decorative ? "" : `Avatar von ${name || username}`}
        width={pixels}
        height={pixels}
        loading="lazy"
        referrerPolicy="no-referrer"
      />
    );
  }
  return (
    <span className={`${classes} ${styles.initials}`} aria-hidden="true">
      {avatarInitials(name, username)}
    </span>
  );
}
