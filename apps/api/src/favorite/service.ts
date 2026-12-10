import { type PrismaClient, TitleType, WatchStatus } from "@myseries/db";
import { formatTitleId, type PublicTitleId } from "../catalog/ids.js";

/** Höchstzahl der Serien, die zur Auswahl angeboten werden. */
export const FAVORITE_CANDIDATE_LIMIT = 100;

/** Lieblingsserie, wie sie im Profil erscheint. */
export interface FavoriteSeries {
  id: PublicTitleId;
  name: string;
  posterPath: string | null;
  backdropPath: string | null;
  genres: string[];
  /** Jahr der Erstausstrahlung oder `null`. */
  year: number | null;
  /** Eigene Bewertung (1–10) oder `null`, nur wenn die Watchlists sichtbar sind. */
  score: number | null;
}

/** Serie, die als Lieblingsserie gewählt werden kann. */
export interface FavoriteCandidate {
  id: PublicTitleId;
  name: string;
  posterPath: string | null;
  /** Eigene Bewertung (1–10) oder `null`. */
  score: number | null;
}

/**
 * Lieblingsserie eines Users. `withScore` legt fest, ob die eigene Bewertung mitkommt (für fremde
 * Betrachter nur mit Watchlist-Freigabe, wie die Bewertungen selbst).
 */
export async function getFavoriteSeries(
  prisma: PrismaClient,
  userId: string,
  withScore: boolean,
): Promise<FavoriteSeries | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      favoriteTitle: {
        select: {
          id: true,
          tmdbId: true,
          type: true,
          name: true,
          posterPath: true,
          backdropPath: true,
          genres: true,
          releaseDate: true,
        },
      },
    },
  });
  const title = user?.favoriteTitle;
  if (!title || title.type !== TitleType.TV) {
    return null;
  }
  const rating = withScore
    ? await prisma.titleRating.findUnique({
        where: { userId_titleId: { userId, titleId: title.id } },
        select: { score: true },
      })
    : null;
  return {
    id: formatTitleId("tv", title.tmdbId),
    name: title.name,
    posterPath: title.posterPath,
    backdropPath: title.backdropPath,
    genres: title.genres.slice(0, 3),
    year: title.releaseDate ? title.releaseDate.getUTCFullYear() : null,
    score: rating?.score ?? null,
  };
}

/**
 * Serien zur Auswahl: alle Serien aus den eigenen Watchlists. Bewertete zuerst (beste zuerst),
 * dann gesehene, dann nach Name.
 */
export async function getFavoriteCandidates(
  prisma: PrismaClient,
  userId: string,
): Promise<FavoriteCandidate[]> {
  const [items, ratings] = await Promise.all([
    prisma.watchlistItem.findMany({
      where: { watchlist: { userId }, title: { type: TitleType.TV } },
      select: {
        status: true,
        title: { select: { id: true, tmdbId: true, name: true, posterPath: true } },
      },
    }),
    prisma.titleRating.findMany({
      where: { userId, title: { type: TitleType.TV } },
      select: { titleId: true, score: true },
    }),
  ]);
  const scores = new Map(ratings.map((row) => [row.titleId, row.score]));
  const byTitle = new Map<string, FavoriteCandidate & { watched: boolean }>();
  for (const item of items) {
    const entry = byTitle.get(item.title.id) ?? {
      id: formatTitleId("tv", item.title.tmdbId),
      name: item.title.name,
      posterPath: item.title.posterPath,
      score: scores.get(item.title.id) ?? null,
      watched: false,
    };
    entry.watched ||= item.status === WatchStatus.WATCHED;
    byTitle.set(item.title.id, entry);
  }
  return [...byTitle.values()]
    .sort(
      (a, b) =>
        (b.score ?? 0) - (a.score ?? 0) ||
        Number(b.watched) - Number(a.watched) ||
        a.name.localeCompare(b.name, "de"),
    )
    .slice(0, FAVORITE_CANDIDATE_LIMIT)
    .map(({ watched: _watched, ...entry }) => entry);
}
