import { readRecap, type WeeklyRecap } from "@/lib/recap";
import { getWithSession } from "@/lib/watchlists-server";

/**
 * Wochenrückblick des eingeloggten Users. `null` ohne gültige Session, `"not-found"` bei einer
 * ungültigen Woche, `undefined`, wenn die API nicht erreichbar ist oder unerwartet antwortet.
 */
export async function getRecap(
  week: string | null,
): Promise<WeeklyRecap | null | "not-found" | undefined> {
  const result = await getWithSession<unknown>(
    week ? `/me/recap?week=${encodeURIComponent(week)}` : "/me/recap",
  );
  if (result === null || result === "not-found") {
    return result;
  }
  return result === undefined ? undefined : readRecap(result);
}
