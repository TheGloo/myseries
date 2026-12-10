import { readUpNextItems, type UpNextItem } from "@/lib/up-next";
import { getWithSession } from "@/lib/watchlists-server";

/**
 * «Weiterschauen» des eingeloggten Users für die Startseite. Liefert `null` ohne gültige Session
 * und `undefined`, wenn die API nicht erreichbar ist oder unerwartet antwortet; die Startseite
 * blendet den Bereich dann einfach aus.
 */
export async function getUpNext(): Promise<UpNextItem[] | null | undefined> {
  const result = await getWithSession<unknown>("/me/progress/up-next");
  if (result === null) {
    return null;
  }
  if (result === undefined || result === "not-found") {
    return undefined;
  }
  return readUpNextItems(result);
}
