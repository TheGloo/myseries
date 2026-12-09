import type { Prisma } from "@myseries/db";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Beginn des auf `now` folgenden UTC-Tags (exklusive Obergrenze für «ausgestrahlt bis heute»). */
export function startOfNextUtcDay(now: Date): Date {
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(start + DAY_MS);
}

/**
 * Markiert alle bereits ausgestrahlten regulären Episoden eines Titels für den User als gesehen
 * (MYS-73). Berücksichtigt werden nur Episoden mit `airDate` bis und mit heute (UTC); Episoden
 * ohne `airDate`, mit künftigem `airDate` und Specials (Staffel 0) werden ausgelassen.
 *
 * Eine Abfrage für die Episoden-IDs und ein `createMany` mit `skipDuplicates`: Bereits gesehene
 * Episoden bleiben unverändert (behalten ihr `watchedAt`), auch bei über 1000 Episoden gibt es
 * keine Einzel-Inserts. Muss im Transaktionsclient des Aufrufers laufen, damit Statusänderung
 * und Fortschritt gemeinsam zurückgerollt werden. Liefert die Zahl neu angelegter Einträge.
 */
export async function markAllAiredEpisodesWatched(
  tx: Prisma.TransactionClient,
  userId: string,
  titleId: string,
  watchedAt: Date,
  now: Date = new Date(),
): Promise<number> {
  const episodes = await tx.episode.findMany({
    where: {
      season: { titleId, seasonNumber: { gt: 0 } },
      airDate: { not: null, lt: startOfNextUtcDay(now) },
    },
    select: { id: true },
  });
  if (episodes.length === 0) {
    return 0;
  }
  const { count } = await tx.episodeProgress.createMany({
    data: episodes.map((episode) => ({ userId, episodeId: episode.id, watchedAt })),
    skipDuplicates: true,
  });
  return count;
}
