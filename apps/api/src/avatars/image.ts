/** Erlaubte Bildformate des Profilbilds. */
export type AvatarContentType = "image/png" | "image/jpeg" | "image/webp";

/** Höchstgrösse eines Profilbilds in Bytes (nach Base64-Dekodierung). */
export const AVATAR_MAX_BYTES = 1024 * 1024;

/**
 * Erkennt das Bildformat anhand der Datei-Signatur (nicht anhand einer Angabe des Clients).
 * Liefert `null` für alles andere, z. B. SVG, GIF oder HTML.
 */
export function detectAvatarType(data: Uint8Array): AvatarContentType | null {
  const startsWith = (bytes: number[], offset = 0) =>
    data.length >= offset + bytes.length && bytes.every((byte, i) => data[offset + i] === byte);

  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }
  if (startsWith([0xff, 0xd8, 0xff])) {
    return "image/jpeg";
  }
  // RIFF....WEBP
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) {
    return "image/webp";
  }
  return null;
}

/** Pfad, unter dem der Browser das Bild über den Web-Proxy (/api/*) lädt; `v` bricht den Cache. */
export function avatarPath(userId: string, version: Date): string {
  return `/api/avatars/${encodeURIComponent(userId)}?v=${version.getTime().toString(36)}`;
}
