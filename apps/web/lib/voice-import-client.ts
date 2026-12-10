/**
 * «Gesehenes nachtragen» im Browser: Treffer zu erkannten Titeln suchen und die bestätigten
 * Einträge speichern (über die bestehenden Watchlist- und Fortschritts-Routen der API).
 */

import type { SearchItem, SearchPage, Title, TitleType } from "@/lib/api";
import { requestApi } from "@/lib/auth-client";
import { setEpisodeWatched, setSeasonWatched } from "@/lib/progress-client";
import {
  AUTO_SELECT_SCORE,
  matchScore,
  type ParsedEntry,
  type WatchedScope,
} from "@/lib/voice-import";
import { addWatchlistItem, fetchMemberships, updateWatchlistItem } from "@/lib/watchlist-client";
import type { WatchlistItem, WatchStatus } from "@/lib/watchlists";

/** Ein möglicher Titel zu einem gesprochenen Begriff. */
export interface Candidate {
  id: string;
  type: TitleType;
  name: string;
  posterPath: string | null;
  releaseDate: string | null;
  score: number;
  /** Steht bereits in der aktuellen Liste. */
  inList: boolean;
}

/** Ein erkannter Eintrag mit Treffern und Auswahl für die Bestätigungsliste. */
export interface ResolvedEntry extends ParsedEntry {
  key: string;
  candidates: Candidate[];
  /** Gewählter Treffer (`null` = überspringen). */
  selectedId: string | null;
  /** Suche fehlgeschlagen (z. B. Server nicht erreichbar). */
  failed: boolean;
}

/** Höchstzahl Treffer pro Begriff in der Auswahl. */
const MAX_CANDIDATES = 5;

async function searchTitles(query: string): Promise<SearchItem[] | null> {
  const params = new URLSearchParams({ q: query.slice(0, 100) });
  const result = await requestApi<SearchPage>("GET", `/api/titles/search?${params.toString()}`);
  return result.ok ? result.data.results : null;
}

function fromListItem(item: WatchlistItem, query: string): Candidate {
  return {
    id: item.title.id,
    type: item.title.type,
    name: item.title.name,
    posterPath: item.title.posterPath,
    releaseDate: item.title.releaseDate,
    score: matchScore(query, item.title.name),
    inList: true,
  };
}

/**
 * Sucht Treffer für einen Eintrag: zuerst passende Titel der aktuellen Liste, dann die
 * Katalogsuche. Mit Staffel- oder Folgenangabe werden Serien bevorzugt.
 */
export async function resolveEntry(
  entry: ParsedEntry,
  listItems: WatchlistItem[],
  index: number,
): Promise<ResolvedEntry> {
  const wantsSeries = entry.scope.kind !== "all";
  const fromList = listItems
    .map((item) => fromListItem(item, entry.query))
    .filter((candidate) => candidate.score >= AUTO_SELECT_SCORE)
    .filter((candidate) => !wantsSeries || candidate.type === "tv");

  const results = await searchTitles(entry.query);
  const listIds = new Set(listItems.map((item) => item.title.id));
  const fromSearch: Candidate[] = (results ?? [])
    .filter((item) => !wantsSeries || item.type === "tv")
    .map((item, position) => ({
      id: item.id,
      type: item.type,
      name: item.name,
      posterPath: item.posterPath,
      releaseDate: item.releaseDate,
      // Bei gleicher Ähnlichkeit gewinnt der populärere (frühere) Treffer.
      score: matchScore(entry.query, item.name) - position * 0.001,
      inList: listIds.has(item.id),
    }));

  const byId = new Map<string, Candidate>();
  for (const candidate of [...fromList, ...fromSearch]) {
    const known = byId.get(candidate.id);
    if (!known || candidate.score > known.score) {
      byId.set(candidate.id, { ...candidate, inList: candidate.inList || Boolean(known?.inList) });
    }
  }
  const candidates = [...byId.values()]
    // Einträge der Liste leicht bevorzugen: dort will man meistens nachtragen.
    .sort((a, b) => b.score + (b.inList ? 0.05 : 0) - (a.score + (a.inList ? 0.05 : 0)))
    .slice(0, MAX_CANDIDATES);
  const best = candidates[0];

  return {
    ...entry,
    key: `${index}-${entry.query}`,
    candidates,
    selectedId: best && best.score >= AUTO_SELECT_SCORE ? best.id : null,
    failed: results === null && fromList.length === 0,
  };
}

export type SaveOutcome =
  | { ok: true; name: string; item: WatchlistItem | null; listName: string | null }
  | { ok: false; name: string; message: string };

async function loadTitle(id: string) {
  return requestApi<Title>("GET", `/api/titles/${encodeURIComponent(id)}`);
}

/** Hakt die Staffeln oder Folgen eines Umfangs ab; liefert eine Fehlermeldung oder `null`. */
async function markScope(
  titleId: string,
  scope: Exclude<WatchedScope, { kind: "all" }>,
): Promise<string | null> {
  const title = await loadTitle(titleId);
  if (!title.ok) {
    return "Die Serie konnte nicht geladen werden.";
  }
  const seasons = title.data.seasons ?? [];
  const known = new Set(seasons.map((season) => season.seasonNumber));
  const full = scope.kind === "seasons" ? scope.seasons : scope.fullSeasons;
  const missing = full.filter((number) => !known.has(number));
  if (scope.kind === "episodes" && !known.has(scope.season)) {
    missing.push(scope.season);
  }
  if (missing.length > 0) {
    return `Staffel ${missing.join(", ")} gibt es bei dieser Serie nicht.`;
  }
  for (const number of full) {
    const result = await setSeasonWatched(titleId, number, true);
    if (!result.ok) {
      return `Staffel ${number} konnte nicht gespeichert werden.`;
    }
  }
  if (scope.kind === "episodes") {
    const episodes = (
      seasons.find((season) => season.seasonNumber === scope.season)?.episodes ?? []
    ).filter((episode) => episode.episodeNumber <= scope.episode);
    for (const episode of episodes) {
      const result = await setEpisodeWatched(episode.id, true);
      if (!result.ok) {
        return `Folge ${episode.episodeNumber} konnte nicht gespeichert werden.`;
      }
    }
  }
  return null;
}

/**
 * Speichert einen bestätigten Eintrag. Ganz gesehen: Status «Gesehen» (die API hakt dabei die
 * ausgestrahlten Folgen ab). Teilweise gesehen: Staffeln/Folgen abhaken und den Titel auf «Läuft»
 * setzen, sofern er noch nicht gesehen ist. Steht der Titel schon in einer eigenen Liste, wird
 * dieser Eintrag geändert (bevorzugt in der aktuellen Liste), sonst kommt er in die aktuelle.
 */
export async function saveEntry(
  listId: string,
  candidate: Candidate,
  scope: WatchedScope,
): Promise<SaveOutcome> {
  const name = candidate.name;
  const partial = scope.kind !== "all" && candidate.type === "tv";

  const memberships = await fetchMemberships(candidate.id);
  if (!memberships.ok) {
    return { ok: false, name, message: "Die Listen konnten nicht geprüft werden." };
  }
  const membership =
    memberships.data.memberships.find((entry) => entry.watchlistId === listId) ??
    memberships.data.memberships[0];

  if (partial) {
    // Titel zuerst in die Liste, damit Staffeln und Folgen sicher in der DB stehen.
    if (!membership) {
      const added = await addWatchlistItem(listId, candidate.id, "WATCHING");
      if (!added.ok) {
        return { ok: false, name, message: "Der Titel konnte nicht hinzugefügt werden." };
      }
      const error = await markScope(candidate.id, scope);
      if (error) {
        return { ok: false, name, message: error };
      }
      return { ok: true, name, item: added.data.item, listName: null };
    }
    const error = await markScope(candidate.id, scope);
    if (error) {
      return { ok: false, name, message: error };
    }
    if (membership.status === "PLANNED") {
      return updateStatus(listId, membership, "WATCHING", name);
    }
    return { ok: true, name, item: null, listName: otherListName(listId, membership) };
  }

  if (!membership) {
    const added = await addWatchlistItem(listId, candidate.id, "WATCHED");
    if (!added.ok) {
      return { ok: false, name, message: "Der Titel konnte nicht hinzugefügt werden." };
    }
    return { ok: true, name, item: added.data.item, listName: null };
  }
  if (membership.status === "WATCHED") {
    return { ok: true, name, item: null, listName: otherListName(listId, membership) };
  }
  return updateStatus(listId, membership, "WATCHED", name);
}

function otherListName(
  listId: string,
  membership: { watchlistId: string; watchlistName: string },
): string | null {
  return membership.watchlistId === listId ? null : membership.watchlistName;
}

async function updateStatus(
  listId: string,
  membership: { watchlistId: string; watchlistName: string; itemId: string },
  status: WatchStatus,
  name: string,
): Promise<SaveOutcome> {
  const result = await updateWatchlistItem(membership.watchlistId, membership.itemId, { status });
  if (!result.ok) {
    return { ok: false, name, message: "Der Status konnte nicht geändert werden." };
  }
  return { ok: true, name, item: result.data.item, listName: otherListName(listId, membership) };
}
