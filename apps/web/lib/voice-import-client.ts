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
 * Speichert einen bestätigten Eintrag in der gewählten Kategorie.
 *
 * - «Gesehen» ohne Staffelangabe: Status «Gesehen» (die API hakt dabei die ausgestrahlten Folgen
 *   ab). Mit Staffel- oder Folgenangabe: diese abhaken und den Titel auf «Läuft» setzen, sofern er
 *   noch nicht gesehen ist.
 * - «Läuft»: Status «Läuft»; genannte Staffeln oder Folgen werden ebenfalls abgehakt.
 * - «Geplant»: nur der Status, kein Fortschritt.
 *
 * Steht der Titel schon in einer eigenen Liste, wird dieser Eintrag geändert (bevorzugt in der
 * aktuellen Liste), sonst kommt er in die aktuelle.
 */
export async function saveEntry(
  listId: string,
  candidate: Candidate,
  scope: WatchedScope,
  category: WatchStatus = "WATCHED",
): Promise<SaveOutcome> {
  const name = candidate.name;
  const progress = scope.kind !== "all" && candidate.type === "tv" && category !== "PLANNED";

  const memberships = await fetchMemberships(candidate.id);
  if (!memberships.ok) {
    return { ok: false, name, message: "Die Listen konnten nicht geprüft werden." };
  }
  const membership =
    memberships.data.memberships.find((entry) => entry.watchlistId === listId) ??
    memberships.data.memberships[0];

  // Teilweise gesehen heisst «Läuft», ausser der Titel ist schon ganz gesehen.
  const target: WatchStatus = progress && category === "WATCHED" ? "WATCHING" : category;

  let item: WatchlistItem | null = null;
  let listName: string | null = null;
  if (!membership) {
    // Titel zuerst in die Liste, damit Staffeln und Folgen sicher in der DB stehen.
    const added = await addWatchlistItem(listId, candidate.id, target);
    if (!added.ok) {
      return { ok: false, name, message: "Der Titel konnte nicht hinzugefügt werden." };
    }
    item = added.data.item;
  } else {
    listName = otherListName(listId, membership);
    const keep = membership.status === target || (progress && membership.status === "WATCHED");
    if (!keep) {
      const updated = await updateWatchlistItem(membership.watchlistId, membership.itemId, {
        status: target,
      });
      if (!updated.ok) {
        return { ok: false, name, message: "Der Status konnte nicht geändert werden." };
      }
      item = updated.data.item;
    }
  }

  if (progress) {
    const error = await markScope(candidate.id, scope);
    if (error) {
      return { ok: false, name, message: error };
    }
  }
  return { ok: true, name, item, listName };
}

function otherListName(
  listId: string,
  membership: { watchlistId: string; watchlistName: string },
): string | null {
  return membership.watchlistId === listId ? null : membership.watchlistName;
}
