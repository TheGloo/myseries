import type { TmdbMediaType } from "../tmdb/index.js";

/** Öffentliche Titel-ID im Format `{type}-{tmdbId}`, z. B. `movie-603` oder `tv-1399`. */
export type PublicTitleId = `${TmdbMediaType}-${number}`;

/** Regex für die Validierung im Fastify-JSON-Schema (positive Ganzzahl ohne führende Null). */
export const PUBLIC_TITLE_ID_PATTERN = "^(movie|tv)-[1-9][0-9]{0,9}$";

export interface ParsedTitleId {
  type: TmdbMediaType;
  tmdbId: number;
}

export function formatTitleId(type: TmdbMediaType, tmdbId: number): PublicTitleId {
  return `${type}-${tmdbId}`;
}

/** Zerlegt eine öffentliche Titel-ID; liefert `null` bei ungültigem Format. */
export function parseTitleId(id: string): ParsedTitleId | null {
  const match = /^(movie|tv)-([1-9][0-9]{0,9})$/.exec(id);
  if (!match) {
    return null;
  }
  const tmdbId = Number(match[2]);
  // TMDB-IDs passen in Postgres-INTEGER (max. 2^31 - 1).
  if (tmdbId > 2_147_483_647) {
    return null;
  }
  return { type: match[1] as TmdbMediaType, tmdbId };
}
