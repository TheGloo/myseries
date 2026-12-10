/**
 * «Aktivitäten» (GET /friends/activity): was Freunde zuletzt geschaut und bewertet haben.
 * Ein Eintrag fasst Episoden, «Gesehen» und Bewertung desselben Freundes zum selben Titel zusammen.
 */

import { requestApi } from "@/lib/auth-client";
import { readScore } from "@/lib/ratings";

export interface ActivityEpisode {
  seasonNumber: number;
  episodeNumber: number;
  name: string;
}

export interface FriendActivity {
  id: string;
  user: { id: string; username: string; displayName: string; avatarUrl: string | null };
  title: { id: string; type: "tv" | "movie"; name: string; posterPath: string | null };
  /** Zeitpunkt des jüngsten Ereignisses (ISO). */
  at: string;
  episodes: { count: number; first: ActivityEpisode; last: ActivityEpisode } | null;
  finished: boolean;
  score: number | null;
}

function isEpisode(value: unknown): value is ActivityEpisode {
  const ep = value as Partial<ActivityEpisode> | null | undefined;
  return typeof ep?.seasonNumber === "number" && typeof ep.episodeNumber === "number";
}

/** Prüft einen Eintrag grob; unerwartete Formen werden verworfen. */
export function readActivity(value: unknown): FriendActivity | null {
  const entry = value as Partial<FriendActivity> | null | undefined;
  if (
    !entry ||
    typeof entry.id !== "string" ||
    typeof entry.user?.username !== "string" ||
    typeof entry.title?.id !== "string" ||
    typeof entry.at !== "string" ||
    Number.isNaN(Date.parse(entry.at))
  ) {
    return null;
  }
  const episodes =
    entry.episodes &&
    typeof entry.episodes.count === "number" &&
    entry.episodes.count > 0 &&
    isEpisode(entry.episodes.first) &&
    isEpisode(entry.episodes.last)
      ? entry.episodes
      : null;
  const score = readScore(entry.score);
  const finished = entry.finished === true;
  if (!episodes && !finished && score === null) {
    return null;
  }
  return {
    id: entry.id,
    user: entry.user,
    title: { ...entry.title, type: entry.title.type === "movie" ? "movie" : "tv" },
    at: entry.at,
    episodes,
    finished,
    score,
  };
}

export async function fetchFriendsActivity() {
  const result = await requestApi<{ items?: unknown } | null>("GET", "/api/friends/activity");
  if (!result.ok) {
    return result;
  }
  const raw = Array.isArray(result.data?.items) ? result.data.items : [];
  const items = raw.map(readActivity).filter((entry): entry is FriendActivity => entry !== null);
  return { ok: true as const, data: items };
}

/** Was der Freund getan hat, z. B. «hat 3 Folgen geschaut» oder «hat den Film gesehen». */
export function activityAction(entry: FriendActivity): string {
  const { episodes, finished, score, title } = entry;
  const parts: string[] = [];
  if (episodes) {
    parts.push(`${episodes.count === 1 ? "eine Folge" : `${episodes.count} Folgen`} geschaut`);
    if (finished) {
      parts.push("die Serie abgeschlossen");
    }
  } else if (finished) {
    parts.push(title.type === "movie" ? "den Film gesehen" : "die Serie fertig geschaut");
  }
  if (score !== null) {
    parts.push("bewertet");
  }
  const last = parts.pop() ?? "";
  return `hat ${parts.length > 0 ? `${parts.join(", ")} und ${last}` : last}`;
}

function code(ep: ActivityEpisode): string {
  return `S${ep.seasonNumber} · E${ep.episodeNumber}`;
}

/**
 * Welche Episoden: «S1 · E3 · Name» bei einer Folge, «S1 · E1–E3» innerhalb einer Staffel,
 * sonst «S1 · E8 bis S2 · E2». `null` ohne Episoden.
 */
export function episodeSpan(entry: FriendActivity): string | null {
  const episodes = entry.episodes;
  if (!episodes) {
    return null;
  }
  const { first, last, count } = episodes;
  if (
    count === 1 ||
    (first.seasonNumber === last.seasonNumber && first.episodeNumber === last.episodeNumber)
  ) {
    return first.name ? `${code(first)} · ${first.name}` : code(first);
  }
  if (first.seasonNumber === last.seasonNumber) {
    return `${code(first)}–E${last.episodeNumber}`;
  }
  return `${code(first)} bis ${code(last)}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const dayFormat = new Intl.DateTimeFormat("de-CH", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const timeFormat = new Intl.DateTimeFormat("de-CH", { hour: "2-digit", minute: "2-digit" });

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Überschrift des Tages: «Heute», «Gestern» oder z. B. «Montag, 7. Dezember». */
export function activityDay(at: string, now: Date = new Date()): string {
  const diff = Math.round((startOfDay(now) - startOfDay(new Date(at))) / DAY_MS);
  if (diff === 0) return "Heute";
  if (diff === 1) return "Gestern";
  return dayFormat.format(new Date(at));
}

/** Uhrzeit, z. B. «20:15». */
export function activityTime(at: string): string {
  return timeFormat.format(new Date(at));
}

/** Teilt die (absteigend sortierten) Einträge in Tage auf. */
export function groupByDay(
  items: FriendActivity[],
  now: Date = new Date(),
): { day: string; items: FriendActivity[] }[] {
  const days: { day: string; items: FriendActivity[] }[] = [];
  for (const item of items) {
    const day = activityDay(item.at, now);
    const last = days[days.length - 1];
    if (last?.day === day) {
      last.items.push(item);
    } else {
      days.push({ day, items: [item] });
    }
  }
  return days;
}
