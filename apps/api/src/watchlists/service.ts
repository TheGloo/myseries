import {
  type Prisma,
  type PrismaClient,
  type Watchlist,
  TitleType,
  WatchStatus,
} from "@myseries/db";
import { formatTitleId, type PublicTitleId } from "../catalog/ids.js";
import { scoresByTitle } from "../ratings/service.js";

/** Name der Standardliste, die jeder User bei der Registrierung erhält. */
export const DEFAULT_WATCHLIST_NAME = "Meine Watchlist";

export const WATCHLIST_NAME_MAX_LENGTH = 60;
/** Höchstzahl Listen pro User (inkl. Standardliste). */
export const MAX_WATCHLISTS_PER_USER = 50;
/** Höchstzahl Einträge pro Liste. */
export const MAX_ITEMS_PER_WATCHLIST = 2000;

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Serialisiert schreibende Watchlist-Operationen eines Users (Transaktions-Advisory-Lock),
 * damit Standardliste und Limits auch bei parallelen Requests eingehalten werden.
 * Nur innerhalb von `prisma.$transaction` aufrufen; der Lock endet mit der Transaktion.
 */
export async function lockUserWatchlists(tx: Prisma.TransactionClient, userId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`watchlists:${userId}`}))`;
}

/** Daten für die Standardliste, z. B. als Nested Create bei der Registrierung. */
export function defaultWatchlistData(): { name: string; isDefault: true } {
  return { name: DEFAULT_WATCHLIST_NAME, isDefault: true };
}

/**
 * Liefert die Standardliste des Users und legt sie bei Bedarf an (idempotent, auch bei
 * parallelen Aufrufen). Gibt es bereits eine normale Liste «Meine Watchlist», wird sie zur
 * Standardliste.
 */
export async function ensureDefaultWatchlist(
  prisma: PrismaClient,
  userId: string,
): Promise<Watchlist> {
  const existing = await findDefault(prisma, userId);
  if (existing) {
    return existing;
  }
  return prisma.$transaction(async (tx) => {
    await lockUserWatchlists(tx, userId);
    const again = await findDefault(tx, userId);
    if (again) {
      return again;
    }
    const sameName = await tx.watchlist.findUnique({
      where: { userId_name: { userId, name: DEFAULT_WATCHLIST_NAME } },
    });
    if (sameName) {
      return tx.watchlist.update({ where: { id: sameName.id }, data: { isDefault: true } });
    }
    return tx.watchlist.create({ data: { userId, ...defaultWatchlistData() } });
  });
}

function findDefault(db: Db, userId: string): Promise<Watchlist | null> {
  return db.watchlist.findFirst({
    where: { userId, isDefault: true },
    orderBy: { createdAt: "asc" },
  });
}

/** `watchedAt` für einen neuen Eintrag: jetzt bei WATCHED, sonst `null`. */
export function watchedAtOnCreate(status: WatchStatus | undefined, now = new Date()): Date | null {
  return status === WatchStatus.WATCHED ? now : null;
}

/**
 * `watchedAt` beim Ändern eines Eintrags (Prisma-Update-Wert; `undefined` = unverändert):
 * Wechsel zu WATCHED setzt jetzt, Wechsel weg von WATCHED setzt `null`. Ohne Statuswechsel
 * (auch beim reinen Verschieben) bleibt der Wert erhalten.
 */
export function watchedAtOnStatusChange(
  current: WatchStatus,
  next: WatchStatus | undefined,
  now = new Date(),
): Date | null | undefined {
  if (next === undefined || next === current) {
    return undefined;
  }
  return next === WatchStatus.WATCHED ? now : null;
}

/**
 * Reihenfolge der Einträge einer Liste: zuerst die selbst sortierten (Position aufsteigend, nur in
 * «Geplant» gesetzt), danach die übrigen, neueste zuerst.
 */
export const watchlistItemOrder = [
  { position: { sort: "asc", nulls: "last" } },
  { addedAt: "desc" },
  { id: "asc" },
] satisfies Prisma.WatchlistItemOrderByWithRelationInput[];

/** Ausgewählte Felder eines Eintrags inkl. Titel für die API-Antworten. */
export const watchlistItemSelect = {
  id: true,
  watchlistId: true,
  titleId: true,
  status: true,
  addedAt: true,
  updatedAt: true,
  watchedAt: true,
  position: true,
  title: {
    select: { type: true, tmdbId: true, name: true, posterPath: true, releaseDate: true },
  },
} satisfies Prisma.WatchlistItemSelect;

export type WatchlistItemRow = Prisma.WatchlistItemGetPayload<{
  select: typeof watchlistItemSelect;
}>;

export interface WatchlistItemDto {
  id: string;
  watchlistId: string;
  titleId: PublicTitleId;
  status: WatchlistItemRow["status"];
  addedAt: string;
  updatedAt: string;
  /** Zeitpunkt des Wechsels zu WATCHED, sonst `null`. */
  watchedAt: string | null;
  /** Bewertung des Listeneigentümers (1–10 Punkte); nur in den Listen-Antworten, sonst fehlt sie. */
  score?: number | null;
  /** Platz in der selbst gewählten Schaureihenfolge von «Geplant» (0 = zuerst), sonst `null`. */
  position: number | null;
  title: {
    id: PublicTitleId;
    type: "movie" | "tv";
    tmdbId: number;
    name: string;
    posterPath: string | null;
    releaseDate: string | null;
  };
}

export function toItemDto(row: WatchlistItemRow): WatchlistItemDto {
  const type = row.title.type === TitleType.MOVIE ? "movie" : "tv";
  const titleId = formatTitleId(type, row.title.tmdbId);
  return {
    id: row.id,
    watchlistId: row.watchlistId,
    titleId,
    status: row.status,
    addedAt: row.addedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    watchedAt: row.watchedAt ? row.watchedAt.toISOString() : null,
    position: row.position,
    title: {
      id: titleId,
      type,
      tmdbId: row.title.tmdbId,
      name: row.title.name,
      posterPath: row.title.posterPath,
      releaseDate: row.title.releaseDate ? row.title.releaseDate.toISOString().slice(0, 10) : null,
    },
  };
}

/**
 * Einträge mit der Bewertung des Listeneigentümers `ownerId` (Feld `score`, `null` ohne
 * Bewertung), z. B. für GET /watchlists/:id.
 */
export async function toItemDtosWithScore(
  prisma: PrismaClient,
  ownerId: string,
  rows: WatchlistItemRow[],
): Promise<WatchlistItemDto[]> {
  const score = await scoresByTitle(
    prisma,
    ownerId,
    rows.map((row) => row.titleId),
  );
  return rows.map((row) => ({ ...toItemDto(row), score: score.get(row.titleId) ?? null }));
}

/** Höchstzahl Posterpfade in `WatchlistDto.previewPosters`. */
export const WATCHLIST_PREVIEW_POSTERS = 4;

/**
 * Prisma-Include für Listenantworten: Anzahl Einträge und die Poster der bis zu
 * {@link WATCHLIST_PREVIEW_POSTERS} zuletzt hinzugefügten Einträge mit Poster. Prisma lädt die
 * Vorschau für alle Listen einer Abfrage gebündelt (keine Abfrage pro Liste).
 */
export const watchlistSummaryInclude = {
  _count: { select: { items: true } },
  items: {
    where: { title: { posterPath: { not: null, notIn: [""] } } },
    orderBy: [{ addedAt: "desc" }, { id: "asc" }],
    take: WATCHLIST_PREVIEW_POSTERS,
    select: { title: { select: { posterPath: true } } },
  },
} satisfies Prisma.WatchlistInclude;

export type WatchlistSummaryRow = Prisma.WatchlistGetPayload<{
  include: typeof watchlistSummaryInclude;
}>;

export interface WatchlistDto {
  id: string;
  name: string;
  isDefault: boolean;
  itemCount: number;
  /**
   * TMDB-Posterpfade der bis zu 4 zuletzt hinzugefügten Einträge mit Poster
   * (`addedAt` absteigend, dann `id`); Einträge ohne Poster fehlen.
   */
  previewPosters: string[];
  createdAt: string;
  updatedAt: string;
}

/** Posterpfade der Vorschau aus einer mit {@link watchlistSummaryInclude} geladenen Liste. */
export function previewPostersOf(row: Pick<WatchlistSummaryRow, "items">): string[] {
  return row.items
    .map((item) => item.title.posterPath)
    .filter((path): path is string => typeof path === "string" && path !== "")
    .slice(0, WATCHLIST_PREVIEW_POSTERS);
}

export function toWatchlistDto(
  list: Watchlist,
  itemCount: number,
  previewPosters: string[] = [],
): WatchlistDto {
  return {
    id: list.id,
    name: list.name,
    isDefault: list.isDefault,
    itemCount,
    previewPosters,
    createdAt: list.createdAt.toISOString(),
    updatedAt: list.updatedAt.toISOString(),
  };
}

/** `WatchlistDto` aus einer mit {@link watchlistSummaryInclude} geladenen Liste. */
export function toWatchlistSummaryDto(row: WatchlistSummaryRow): WatchlistDto {
  return toWatchlistDto(row, row._count.items, previewPostersOf(row));
}
