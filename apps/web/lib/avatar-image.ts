/** Kantenlänge des gespeicherten Profilbilds in Pixeln. */
export const AVATAR_SIZE = 256;

/** Grösste Datei, die überhaupt verarbeitet wird (vor dem Verkleinern). */
export const AVATAR_SOURCE_MAX_BYTES = 15 * 1024 * 1024;

/** Formate, die der Dateidialog anbietet und die wir verarbeiten. */
export const AVATAR_ACCEPT = "image/png,image/jpeg,image/webp";

const ACCEPTED_TYPES = new Set(AVATAR_ACCEPT.split(","));

export class AvatarImageError extends Error {}

/** Prüft die gewählte Datei, bevor sie gelesen wird; liefert eine Fehlermeldung oder `null`. */
export function avatarFileError(file: Pick<File, "type" | "size">): string | null {
  if (!ACCEPTED_TYPES.has(file.type)) {
    return "Bitte wähle ein Bild im Format PNG, JPEG oder WebP.";
  }
  if (file.size > AVATAR_SOURCE_MAX_BYTES) {
    return "Das Bild ist zu gross (höchstens 15 MB).";
  }
  return null;
}

/** Quadratischer Ausschnitt aus der Mitte (Quelle in Pixeln). */
export function centerSquare(width: number, height: number) {
  const side = Math.min(width, height);
  return { sx: (width - side) / 2, sy: (height - side) / 2, side };
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Schneidet das Bild quadratisch aus der Mitte zu und verkleinert es auf AVATAR_SIZE.
 * Ergebnis ist WebP, in Browsern ohne WebP-Encoder JPEG. Metadaten (z. B. GPS) fallen dabei weg.
 */
export async function resizeAvatar(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    // Beachtet die EXIF-Ausrichtung von Handyfotos.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new AvatarImageError("Das Bild konnte nicht gelesen werden.");
  }
  try {
    const { sx, sy, side } = centerSquare(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new AvatarImageError("Das Bild konnte nicht verarbeitet werden.");
    }
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

    const webp = await canvasToBlob(canvas, "image/webp", 0.85);
    if (webp?.type === "image/webp") {
      return webp;
    }
    const jpeg = await canvasToBlob(canvas, "image/jpeg", 0.85);
    if (!jpeg) {
      throw new AvatarImageError("Das Bild konnte nicht verarbeitet werden.");
    }
    return jpeg;
  } finally {
    bitmap.close();
  }
}

/** Base64 (ohne data:-Präfix) eines Blobs. */
export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
