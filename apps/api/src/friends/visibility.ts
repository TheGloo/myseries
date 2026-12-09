import { FriendshipStatus, type PrismaClient, Visibility } from "@myseries/db";

/**
 * Sichtbarkeitsprüfung für Profile und Profilbereiche (zentraler Kern für alle Features, die
 * Daten anderer User anzeigen, z. B. Freundesprofile, Watchlists, Statistiken).
 *
 * Regeln:
 * - Der Eigentümer sieht immer alles.
 * - `profile` richtet sich nach `profileVisibility`.
 * - `watchlists` und `stats` sind nur sichtbar, wenn das Profil UND der Bereich freigegeben sind.
 * - `FRIENDS` heisst: es besteht eine Freundschaft mit Status `ACCEPTED` (Richtung egal).
 * - Anonyme Betrachter sehen nur `PUBLIC`; `NOBODY` sieht nur der Eigentümer.
 */

/** Sichtbarkeitsbereiche eines Profils. */
export type VisibilityArea = "profile" | "watchlists" | "stats";

export const VISIBILITY_AREAS: readonly VisibilityArea[] = ["profile", "watchlists", "stats"];

/** Eingaben für {@link decideVisibility}; enthält nur bereits ermittelte Fakten, keine IDs. */
export interface VisibilityInput {
  /** Betrachter ist der Eigentümer. */
  isSelf: boolean;
  /** Zwischen Betrachter und Eigentümer besteht eine angenommene Freundschaft (ACCEPTED). */
  isFriend: boolean;
  /** Betrachter ist angemeldet. */
  isAuthenticated: boolean;
  /** `profileVisibility` des Eigentümers. */
  profileVisibility: Visibility;
  /**
   * Sichtbarkeit des geprüften Bereichs (`watchlistVisibility` bzw. `statsVisibility`).
   * Für `area = "profile"` wird der Wert ignoriert.
   */
  areaVisibility: Visibility;
  area: VisibilityArea;
}

/** Erfüllt der Betrachter die Stufe `visibility`? (ohne Eigentümer-Sonderfall) */
function allows(
  visibility: Visibility,
  viewer: { isFriend: boolean; isAuthenticated: boolean },
): boolean {
  switch (visibility) {
    case Visibility.PUBLIC:
      return true;
    case Visibility.FRIENDS:
      return viewer.isAuthenticated && viewer.isFriend;
    case Visibility.NOBODY:
      return false;
  }
}

/**
 * Reine Entscheidungsfunktion: Darf der Betrachter den Bereich `area` sehen?
 * Ohne Datenbankzugriff, damit sie vollständig unit-testbar ist; {@link canView} ermittelt die
 * Eingaben aus der DB und ruft diese Funktion auf.
 */
export function decideVisibility(input: VisibilityInput): boolean {
  if (input.isSelf) {
    return true;
  }
  if (!allows(input.profileVisibility, input)) {
    return false;
  }
  if (input.area === "profile") {
    return true;
  }
  return allows(input.areaVisibility, input);
}

/** Sortiertes ID-Paar (`userLowId < userHighId`) für die richtungsunabhängige Friendship-Suche. */
export function friendshipPair(a: string, b: string): { userLowId: string; userHighId: string } {
  return a < b ? { userLowId: a, userHighId: b } : { userLowId: b, userHighId: a };
}

/**
 * Sind `a` und `b` befreundet (Friendship mit Status `ACCEPTED`, Richtung egal)?
 * PENDING und DECLINED zählen nicht; ein User ist nicht mit sich selbst befreundet.
 */
export async function areFriends(prisma: PrismaClient, a: string, b: string): Promise<boolean> {
  if (a === b) {
    return false;
  }
  const friendship = await prisma.friendship.findUnique({
    where: { userLowId_userHighId: friendshipPair(a, b) },
    select: { status: true },
  });
  return friendship?.status === FriendshipStatus.ACCEPTED;
}

function areaVisibilityOf(
  owner: {
    profileVisibility: Visibility;
    watchlistVisibility: Visibility;
    statsVisibility: Visibility;
  },
  area: VisibilityArea,
): Visibility {
  switch (area) {
    case "profile":
      return owner.profileVisibility;
    case "watchlists":
      return owner.watchlistVisibility;
    case "stats":
      return owner.statsVisibility;
  }
}

/**
 * Darf `viewerId` (oder ein anonymer Betrachter mit `null`) den Bereich `area` des Users
 * `ownerId` sehen? Unbekannte Eigentümer liefern `false`.
 *
 * Aufrufer sollten bei `false` dieselbe Antwort geben wie für einen unbekannten User (z. B. 404),
 * damit die Existenz privater Profile nicht erkennbar ist.
 */
export async function canView(
  prisma: PrismaClient,
  viewerId: string | null,
  ownerId: string,
  area: VisibilityArea,
): Promise<boolean> {
  if (viewerId !== null && viewerId === ownerId) {
    return true;
  }
  const owner = await prisma.user.findUnique({
    where: { id: ownerId },
    select: { profileVisibility: true, watchlistVisibility: true, statsVisibility: true },
  });
  if (!owner) {
    return false;
  }
  const isAuthenticated = viewerId !== null;
  return decideVisibility({
    isSelf: false,
    isFriend: isAuthenticated ? await areFriends(prisma, viewerId, ownerId) : false,
    isAuthenticated,
    profileVisibility: owner.profileVisibility,
    areaVisibility: areaVisibilityOf(owner, area),
    area,
  });
}
