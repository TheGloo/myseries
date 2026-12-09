import type { PrismaClient } from "@myseries/db";
import { z } from "zod";
import { ApiError } from "../http/errors.js";
import { canView, type VisibilityArea } from "../friends/visibility.js";

/** Öffentliche Felder eines fremden Users (nie E-Mail, Passwort-Hash oder Privacy-Rohwerte). */
export const visibleUserSelect = {
  id: true,
  username: true,
  displayName: true,
  avatarUrl: true,
  createdAt: true,
} as const;

export interface VisibleUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  createdAt: Date;
}

/** Benutzername aus dem Pfad; Usernamen sind kleingeschrieben gespeichert (case-insensitive). */
export const usernameParamSchema = z.string().trim().toLowerCase().min(1).max(64);

/**
 * Einheitliche Antwort für unbekannte User und fehlende Berechtigung (identischer Body), damit die
 * Existenz privater Profile nicht erkennbar ist.
 */
export function userNotFound(): ApiError {
  return new ApiError(404, "NOT_FOUND", "Nicht gefunden.");
}

/**
 * Löst `username` (Gross/klein egal) auf und prüft, ob `viewerId` (anonym `null`) den Bereich
 * `area` sehen darf. Unbekannter User oder keine Berechtigung → `404 NOT_FOUND`.
 * Gemeinsamer Helfer für Profil-, Watchlist- und Stats-Routen.
 */
export async function resolveVisibleUser(
  prisma: PrismaClient,
  username: string,
  viewerId: string | null,
  area: VisibilityArea,
): Promise<VisibleUser> {
  const parsed = usernameParamSchema.safeParse(username);
  if (!parsed.success) {
    throw userNotFound();
  }
  const user = await prisma.user.findUnique({
    where: { username: parsed.data },
    select: visibleUserSelect,
  });
  if (!user || !(await canView(prisma, viewerId, user.id, area))) {
    throw userNotFound();
  }
  return user;
}
