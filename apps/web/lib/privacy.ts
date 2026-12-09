/**
 * Privatsphäre-Einstellungen: Typen, Beschriftungen und Fehlermeldungen (ohne Server-only-Importe).
 * Werte entsprechen dem Prisma-Enum `Visibility` bzw. GET/PATCH /me/privacy der API.
 */

import type { AuthRequestError } from "@/lib/auth";

export type Visibility = "NOBODY" | "FRIENDS" | "PUBLIC";

export interface PrivacySettings {
  profileVisibility: Visibility;
  watchlistVisibility: Visibility;
  statsVisibility: Visibility;
}

export type PrivacyField = keyof PrivacySettings;

/** Auswahlmöglichkeiten, von restriktiv nach offen sortiert. */
export const VISIBILITY_OPTIONS: readonly { value: Visibility; label: string }[] = [
  { value: "NOBODY", label: "Niemand" },
  { value: "FRIENDS", label: "Nur Freunde" },
  { value: "PUBLIC", label: "Alle" },
];

export const VISIBILITY_LABELS: Record<Visibility, string> = {
  NOBODY: "Niemand",
  FRIENDS: "Nur Freunde",
  PUBLIC: "Alle",
};

/** Felder des Formulars mit Beschriftung und kurzer Erklärung. */
export const PRIVACY_FIELDS: readonly { name: PrivacyField; label: string; hint: string }[] = [
  {
    name: "profileVisibility",
    label: "Profil",
    hint: "Wer dein Profil mit Anzeigename, Benutzername und Avatar sehen kann.",
  },
  {
    name: "watchlistVisibility",
    label: "Watchlists",
    hint: "Wer deine Watchlists mit Filmen und Serien sehen kann.",
  },
  {
    name: "statsVisibility",
    label: "Statistiken",
    hint: "Wer deine Statistiken (z. B. gesehene Folgen und Filme) sehen kann.",
  },
];

const VISIBILITY_RANK: Record<Visibility, number> = { NOBODY: 0, FRIENDS: 1, PUBLIC: 2 };

export function isVisibility(value: unknown): value is Visibility {
  return value === "NOBODY" || value === "FRIENDS" || value === "PUBLIC";
}

/** Wirksame Sichtbarkeit eines Bereichs: nie offener als das Profil. */
export function effectiveVisibility(area: Visibility, profile: Visibility): Visibility {
  return VISIBILITY_RANK[area] > VISIBILITY_RANK[profile] ? profile : area;
}

/** Prüft eine API-Antwort `{ privacy: {...} }` und liefert die Einstellungen oder `undefined`. */
export function parsePrivacy(payload: unknown): PrivacySettings | undefined {
  const privacy = (payload as { privacy?: Partial<Record<PrivacyField, unknown>> } | undefined)
    ?.privacy;
  if (
    !privacy ||
    !isVisibility(privacy.profileVisibility) ||
    !isVisibility(privacy.watchlistVisibility) ||
    !isVisibility(privacy.statsVisibility)
  ) {
    return undefined;
  }
  return {
    profileVisibility: privacy.profileVisibility,
    watchlistVisibility: privacy.watchlistVisibility,
    statsVisibility: privacy.statsVisibility,
  };
}

/** Übersetzt Fehler beim Speichern der Privatsphäre-Einstellungen in deutsche Meldungen. */
export function privacyErrorMessage(error: AuthRequestError): string {
  switch (error.status) {
    case 0:
      return "Der Server ist nicht erreichbar. Bitte prüfe deine Verbindung und versuche es erneut.";
    case 400:
      return "Die Auswahl ist ungültig. Bitte lade die Seite neu und versuche es erneut.";
    case 401:
      return "Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.";
    case 429:
      return "Zu viele Versuche. Bitte warte einen Moment und versuche es später erneut.";
    default:
      return "Die Einstellungen konnten nicht gespeichert werden. Bitte versuche es später erneut.";
  }
}
