/**
 * «Zuletzt geschaut» im Profil (GET /users/:username/activity): was ein User zuletzt geschaut und
 * bewertet hat. Ein Eintrag fasst Episoden, «Gesehen» und Bewertung zum selben Titel zusammen.
 */

import { requestApi } from "@/lib/auth-client";
import { readScore } from "@/lib/ratings";

export interface ActivityEpisode {
  seasonNumber: number;
  episodeNumber: number;
  name: string;
}

export interface Activity {
  id: string;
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
export function readActivity(value: unknown): Activity | null {
  const entry = value as Partial<Activity> | null | undefined;
  if (
    !entry ||
    typeof entry.id !== "string" ||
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
    title: { ...entry.title, type: entry.title.type === "movie" ? "movie" : "tv" },
    at: entry.at,
    episodes,
    finished,
    score,
  };
}

export async function fetchUserActivity(username: string) {
  const result = await requestApi<{ items?: unknown } | null>(
    "GET",
    `/api/users/${encodeURIComponent(username)}/activity`,
  );
  if (!result.ok) {
    return result;
  }
  const raw = Array.isArray(result.data?.items) ? result.data.items : [];
  const items = raw.map(readActivity).filter((entry): entry is Activity => entry !== null);
  return { ok: true as const, data: items };
}

/** Was passiert ist, z. B. «3 Folgen geschaut» oder «Film gesehen und bewertet». */
export function activityAction(entry: Activity): string {
  const { episodes, finished, score, title } = entry;
  const parts: string[] = [];
  if (episodes) {
    parts.push(`${episodes.count === 1 ? "Eine Folge" : `${episodes.count} Folgen`} geschaut`);
    if (finished) {
      parts.push("Serie abgeschlossen");
    }
  } else if (finished) {
    parts.push(title.type === "movie" ? "Film gesehen" : "Serie fertig geschaut");
  }
  if (score !== null) {
    parts.push(parts.length === 0 ? "Bewertet" : "bewertet");
  }
  const last = parts.pop() ?? "";
  return parts.length > 0 ? `${parts.join(", ")} und ${last}` : last;
}

function code(ep: ActivityEpisode): string {
  return `S${ep.seasonNumber} · E${ep.episodeNumber}`;
}

/**
 * Welche Episoden: «S1 · E3 · Name» bei einer Folge, «S1 · E1–E3» innerhalb einer Staffel,
 * sonst «S1 · E8 bis S2 · E2». `null` ohne Episoden.
 */
export function episodeSpan(entry: Activity): string | null {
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
  items: Activity[],
  now: Date = new Date(),
): { day: string; items: Activity[] }[] {
  const days: { day: string; items: Activity[] }[] = [];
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
