import { type PrismaClient, TitleType, WatchStatus } from "@myseries/db";
import { formatTitleId, type PublicTitleId } from "../catalog/ids.js";

/** Bewertungsskala: ganze Punkte von 1 bis 10. */
export const RATING_MIN_SCORE = 1;
export const RATING_MAX_SCORE = 10;

/** Höchstzahl Bewertungen in GET /users/:username/ratings (neueste zuerst). */
export const USER_RATINGS_LIMIT = 60;

export interface RatingDto {
  score: number;
  /** Zeitpunkt der letzten Änderung. */
  ratedAt: string;
}

export interface RatedTitleDto extends RatingDto {
  title: {
    id: PublicTitleId;
    type: "movie" | "tv";
    name: string;
    posterPath: string | null;
    releaseDate: string | null;
  };
}

export interface UserRatings {
  /** Anzahl aller Bewertungen (auch jenseits von {@link USER_RATINGS_LIMIT}). */
  total: number;
  /** Durchschnitt über alle Bewertungen, eine Nachkommastelle; `null` ohne Bewertungen. */
  average: number | null;
  ratings: RatedTitleDto[];
}

/**
 * Darf der User den Titel (interne ID) bewerten? Ja, wenn er ihn in einer eigenen Watchlist als
 * «Gesehen» oder «Läuft» führt oder (Serien) mindestens eine Episode gesehen hat.
 */
export async function canRateTitle(
  prisma: PrismaClient,
  userId: string,
  titleId: string,
): Promise<boolean> {
  const [item, progress] = await Promise.all([
    prisma.watchlistItem.findFirst({
      where: {
        titleId,
        watchlist: { userId },
        status: { in: [WatchStatus.WATCHED, WatchStatus.WATCHING] },
      },
      select: { id: true },
    }),
    prisma.episodeProgress.findFirst({
      where: { userId, episode: { season: { titleId } } },
      select: { id: true },
    }),
  ]);
  return item !== null || progress !== null;
}

export function toRatingDto(row: { score: number; updatedAt: Date }): RatingDto {
  return { score: row.score, ratedAt: row.updatedAt.toISOString() };
}

/** Punkte des Users pro interner Titel-ID (nur bewertete Titel). */
export async function scoresByTitle(
  prisma: PrismaClient,
  userId: string,
  titleIds: readonly string[],
): Promise<Map<string, number>> {
  if (titleIds.length === 0) {
    return new Map();
  }
  const rows = await prisma.titleRating.findMany({
    where: { userId, titleId: { in: [...new Set(titleIds)] } },
    select: { titleId: true, score: true },
  });
  return new Map(rows.map((row) => [row.titleId, row.score]));
}

/** Bewertungen eines Users, neueste zuerst, mit Anzahl und Durchschnitt. */
export async function getUserRatings(prisma: PrismaClient, userId: string): Promise<UserRatings> {
  const [rows, aggregate] = await Promise.all([
    prisma.titleRating.findMany({
      where: { userId },
      orderBy: [{ updatedAt: "desc" }, { titleId: "asc" }],
      take: USER_RATINGS_LIMIT,
      select: {
        score: true,
        updatedAt: true,
        title: {
          select: { type: true, tmdbId: true, name: true, posterPath: true, releaseDate: true },
        },
      },
    }),
    prisma.titleRating.aggregate({
      where: { userId },
      _count: { _all: true },
      _avg: { score: true },
    }),
  ]);
  const average = aggregate._avg.score;
  return {
    total: aggregate._count._all,
    average: average === null ? null : Math.round(average * 10) / 10,
    ratings: rows.map((row) => {
      const type = row.title.type === TitleType.MOVIE ? "movie" : "tv";
      return {
        ...toRatingDto(row),
        title: {
          id: formatTitleId(type, row.title.tmdbId),
          type,
          name: row.title.name,
          posterPath: row.title.posterPath,
          releaseDate: row.title.releaseDate
            ? row.title.releaseDate.toISOString().slice(0, 10)
            : null,
        },
      };
    }),
  };
}
