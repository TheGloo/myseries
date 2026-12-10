import { readUpcoming, type UpcomingResult } from "@/lib/upcoming";
import { getWithSession } from "@/lib/watchlists-server";

/**
 * «Demnächst» des eingeloggten Users. `null` ohne gültige Session, `undefined`, wenn die API
 * nicht erreichbar ist oder unerwartet antwortet.
 */
export async function getUpcoming(): Promise<UpcomingResult | null | undefined> {
  const result = await getWithSession<unknown>("/me/upcoming");
  if (result === null) {
    return null;
  }
  if (result === undefined || result === "not-found") {
    return undefined;
  }
  return readUpcoming(result);
}
