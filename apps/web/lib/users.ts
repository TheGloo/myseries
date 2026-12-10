import type { AuthResult } from "@/lib/auth-client";
import { requestApi } from "@/lib/auth-client";
import type { Relation } from "@/lib/friends";
import { type FavoriteSeries, readFavorite } from "@/lib/favorite";
import { type NowWatching, readNowWatching } from "@/lib/now-watching";
import { previewPostersOf, type StatusFilter, type WatchlistItem } from "@/lib/watchlists";

/** Antwort von GET /users/:username/profile (öffentliche Felder, nie E-Mail). */
export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  memberSince: string;
  relation: Relation;
  isSelf: boolean;
  can: { stats: boolean; watchlists: boolean };
  /** «Schaue ich gerade» (nur mit Stats-Freigabe, sonst `null`; fehlt bei älteren API-Ständen). */
  nowWatching?: NowWatching | null;
  /** Lieblingsserie (fehlt bei älteren API-Ständen). */
  favoriteSeries?: FavoriteSeries | null;
}

export interface GenreCount {
  genre: string;
  count: number;
}

export interface ActivityWeek {
  /** ISO-Woche, z. B. `2026-W50`. */
  week: string;
  /** Montag der Woche (UTC), `YYYY-MM-DD`. */
  weekStart: string;
  episodes: number;
  movies: number;
}

export interface CurrentlyWatching {
  titleId: string;
  name: string;
  posterPath: string | null;
  watchedEpisodes: number;
  totalEpisodes: number;
  lastWatchedAt: string | null;
}

/** Antwort von GET /users/:username/stats (siehe apps/api/src/users/stats.service.ts). */
export interface UserStats {
  moviesWatched: number;
  seriesWatched: number;
  seriesStarted: number;
  episodesWatched: number;
  watchTimeHours: number;
  watchTimeIncomplete: boolean;
  topGenres: GenreCount[];
  activity: ActivityWeek[];
  currentlyWatching: CurrentlyWatching[];
}

function profilePath(username: string, area: "profile" | "stats"): string {
  return `/api/users/${encodeURIComponent(username)}/${area}`;
}

export async function fetchUserProfile(username: string): Promise<AuthResult<UserProfile>> {
  const result = await requestApi<UserProfile>("GET", profilePath(username, "profile"));
  return result.ok
    ? {
        ok: true,
        data: {
          ...result.data,
          nowWatching: readNowWatching(result.data?.nowWatching),
          favoriteSeries: readFavorite(result.data?.favoriteSeries),
        },
      }
    : result;
}

/** Lädt die Stats und ergänzt fehlende Felder mit 0 bzw. leeren Listen. */
export async function fetchUserStats(username: string): Promise<AuthResult<UserStats>> {
  const result = await requestApi<unknown>("GET", profilePath(username, "stats"));
  return result.ok ? { ok: true, data: normalizeStats(result.data) } : result;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function list<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function normalizeStats(raw: unknown): UserStats {
  const data = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    moviesWatched: count(data.moviesWatched),
    seriesWatched: count(data.seriesWatched),
    seriesStarted: count(data.seriesStarted),
    episodesWatched: count(data.episodesWatched),
    watchTimeHours: count(data.watchTimeHours),
    watchTimeIncomplete: data.watchTimeIncomplete === true,
    topGenres: list<GenreCount>(data.topGenres),
    activity: list<ActivityWeek>(data.activity).map((week) => ({
      ...week,
      episodes: count(week.episodes),
      movies: count(week.movies),
    })),
    currentlyWatching: list<CurrentlyWatching>(data.currentlyWatching).map((entry) => ({
      ...entry,
      watchedEpisodes: count(entry.watchedEpisodes),
      totalEpisodes: count(entry.totalEpisodes),
    })),
  };
}

/** Pfad der Profilseite eines Users. */
export function profileHref(username: string): string {
  return `/u/${encodeURIComponent(username)}`;
}

const RELATION_LABELS: Record<Relation, string> = {
  friends: "Befreundet",
  outgoing: "Freundschaftsanfrage gesendet",
  incoming: "Freundschaftsanfrage erhalten",
  none: "Nicht befreundet",
};

export function relationLabel(relation: Relation): string {
  return RELATION_LABELS[relation] ?? RELATION_LABELS.none;
}

const numberFormat = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 1 });

export function formatNumber(value: number): string {
  return numberFormat.format(value);
}

/** Sehzeit in Stunden, z. B. «12.5 Std.». */
export function formatHours(hours: number): string {
  return `${formatNumber(hours)} Std.`;
}

/** Eintrag von GET /users/:username/watchlists (freigegebene Listen eines Users). */
export interface SharedWatchlist {
  id: string;
  name: string;
  isDefault: boolean;
  itemCount: number;
  /**
   * Posterpfade der Vorschau wie `Watchlist.previewPosters`. Fehlt das Feld in der Antwort
   * (ältere API-Stände), setzt der Client `[]` (siehe `previewPostersOf`).
   */
  previewPosters: string[];
}

/** Antwort von GET /users/:username/watchlists/:id (read-only, Einträge nach Status gefiltert). */
export interface SharedWatchlistDetail {
  watchlist: SharedWatchlist;
  items: WatchlistItem[];
}

function watchlistsPath(username: string): string {
  return `/api/users/${encodeURIComponent(username)}/watchlists`;
}

export async function fetchUserWatchlists(
  username: string,
): Promise<AuthResult<SharedWatchlist[]>> {
  const result = await requestApi<unknown>("GET", watchlistsPath(username));
  return result.ok
    ? {
        ok: true,
        data: list<SharedWatchlist>(result.data).map((entry) => ({
          ...entry,
          itemCount: count(entry.itemCount),
          previewPosters: previewPostersOf(entry),
        })),
      }
    : result;
}

/** Lädt eine freigegebene Liste; den Statusfilter wendet die API an. */
export async function fetchUserWatchlist(
  username: string,
  id: string,
  filter: StatusFilter = "all",
): Promise<AuthResult<SharedWatchlistDetail>> {
  const query = filter === "all" ? "" : `?status=${filter}`;
  const result = await requestApi<Partial<SharedWatchlistDetail> | null>(
    "GET",
    `${watchlistsPath(username)}/${encodeURIComponent(id)}${query}`,
  );
  if (!result.ok) {
    return result;
  }
  const watchlist = result.data?.watchlist;
  if (!watchlist) {
    return { ok: false, error: { status: 500 } };
  }
  return {
    ok: true,
    data: {
      watchlist: {
        ...watchlist,
        itemCount: count(watchlist.itemCount),
        previewPosters: previewPostersOf(watchlist),
      },
      items: list<WatchlistItem>(result.data?.items),
    },
  };
}

/** URL der read-only Listendetailseite einer fremden Watchlist, z. B. `/u/anna/watchlists/w1`. */
export function sharedWatchlistHref(
  username: string,
  id: string,
  filter: StatusFilter = "all",
): string {
  const base = `${profileHref(username)}/watchlists/${encodeURIComponent(id)}`;
  return filter === "all" ? base : `${base}?status=${filter.toLowerCase()}`;
}
