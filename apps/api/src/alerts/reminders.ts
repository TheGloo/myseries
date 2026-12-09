import { NotificationKind, ReleaseKind, type Prisma, type PrismaClient } from "@myseries/db";
import {
  DEFAULT_ALERTS_TIMEZONE,
  dayNumber,
  localDateKey,
  utcDateKey,
  utcMidnight,
} from "./dates.js";
import { loadTitleWatchers } from "./recipients.js";
import { MAX_REMINDER_DAYS_BEFORE } from "./settings.js";

/** Höchstens so viele Notifications pro createMany. */
const INSERT_CHUNK_SIZE = 1_000;

export interface CreateRemindersOptions {
  prisma: PrismaClient;
  /** Zeitzone für «heute» (ALERTS_TIMEZONE), Default Europe/Zurich. */
  timeZone?: string;
  /** Injizierbare Uhr (Tests). */
  now?: () => Date;
}

export interface CreateRemindersResult {
  /** Geprüfte künftige Termine von Watchlist-Titeln. */
  dates: number;
  /** Neu erzeugte Erinnerungen. */
  reminders: number;
}

/** Ein künftiger Termin eines Watchlist-Titels. */
export interface ReminderSource {
  /** Stabile Referenz des Termins, z. B. episode:{id} oder title:{id}:theatrical. */
  ref: string;
  titleId: string;
  kind: ReleaseKind;
  /** Termin als Kalenderdatum YYYY-MM-DD. */
  date: string;
  payload: Prisma.InputJsonObject;
}

/** Deduplizierungsschlüssel einer Erinnerung; ein geänderter Termin ergibt einen neuen Schlüssel. */
export function reminderDedupeKey(ref: string, date: string, daysBefore: number): string {
  return `reminder:${ref}:${date}:${daysBefore}`;
}

/**
 * Ob eine Erinnerung mit `daysBefore` heute fällig ist: heute >= Termin - daysBefore und
 * heute <= Termin (beide Daten als YYYY-MM-DD).
 */
export function isReminderDue(today: string, date: string, daysBefore: number): boolean {
  const daysUntil = dayNumber(date) - dayNumber(today);
  return daysUntil >= 0 && daysUntil <= daysBefore;
}

/**
 * Lädt die künftigen Termine (heute bis heute + MAX_REMINDER_DAYS_BEFORE) aller Titel, die in
 * mindestens einer Watchlist stehen: Episode.airDate sowie Kinostart und digitaler Termin.
 */
export async function loadReminderSources(
  prisma: PrismaClient,
  today: string,
): Promise<ReminderSource[]> {
  const range = {
    gte: utcMidnight(today),
    lt: utcMidnight(today, MAX_REMINDER_DAYS_BEFORE + 1),
  };
  const watched = { watchlistItems: { some: {} } } satisfies Prisma.TitleWhereInput;

  const [episodes, titles] = await Promise.all([
    prisma.episode.findMany({
      where: { airDate: range, season: { title: watched } },
      select: {
        id: true,
        name: true,
        episodeNumber: true,
        airDate: true,
        season: {
          select: {
            seasonNumber: true,
            titleId: true,
            title: { select: { name: true, type: true } },
          },
        },
      },
    }),
    prisma.title.findMany({
      where: {
        ...watched,
        OR: [{ theatricalReleaseDate: range }, { digitalReleaseDate: range }],
      },
      select: {
        id: true,
        name: true,
        type: true,
        theatricalReleaseDate: true,
        digitalReleaseDate: true,
      },
    }),
  ]);

  const sources: ReminderSource[] = [];
  for (const episode of episodes) {
    if (!episode.airDate) {
      continue;
    }
    const date = utcDateKey(episode.airDate);
    sources.push({
      ref: `episode:${episode.id}`,
      titleId: episode.season.titleId,
      kind: ReleaseKind.EPISODE_AIR,
      date,
      payload: {
        releaseKind: ReleaseKind.EPISODE_AIR,
        titleName: episode.season.title.name,
        titleType: episode.season.title.type,
        seasonNumber: episode.season.seasonNumber,
        episodeNumber: episode.episodeNumber,
        episodeName: episode.name,
        date,
      },
    });
  }
  for (const title of titles) {
    const candidates: [ReleaseKind, string, Date | null][] = [
      [ReleaseKind.THEATRICAL, "theatrical", title.theatricalReleaseDate],
      [ReleaseKind.DIGITAL, "digital", title.digitalReleaseDate],
    ];
    for (const [kind, suffix, value] of candidates) {
      if (!value || value < range.gte || value >= range.lt) {
        continue;
      }
      const date = utcDateKey(value);
      sources.push({
        ref: `title:${title.id}:${suffix}`,
        titleId: title.id,
        kind,
        date,
        payload: {
          releaseKind: kind,
          titleName: title.name,
          titleType: title.type,
          seasonNumber: null,
          episodeNumber: null,
          episodeName: null,
          date,
        },
      });
    }
  }
  return sources;
}

/**
 * Erzeugt fällige Erinnerungen: für jeden künftigen Termin eines Watchlist-Titels und jeden
 * User mit dem Titel in einer Watchlist und effektivem reminderDaysBefore, sofern heute (in
 * `timeZone`) im Fenster [Termin - daysBefore, Termin] liegt. Dank dedupeKey
 * reminder:{ref}:{YYYY-MM-DD}:{daysBefore} entsteht pro Termin höchstens eine Erinnerung,
 * auch über mehrere Tage hinweg.
 */
export async function createDueReminders(
  options: CreateRemindersOptions,
): Promise<CreateRemindersResult> {
  const { prisma } = options;
  const timeZone = options.timeZone ?? DEFAULT_ALERTS_TIMEZONE;
  const now = options.now ?? (() => new Date());
  const today = localDateKey(now(), timeZone);

  const sources = await loadReminderSources(prisma, today);
  const watchers = await loadTitleWatchers(
    prisma,
    sources.map((source) => source.titleId),
  );

  const data: Prisma.NotificationCreateManyInput[] = [];
  for (const source of sources) {
    for (const watcher of watchers.get(source.titleId) ?? []) {
      const daysBefore = watcher.settings.reminderDaysBefore;
      if (daysBefore === null || !isReminderDue(today, source.date, daysBefore)) {
        continue;
      }
      data.push({
        userId: watcher.userId,
        kind: NotificationKind.REMINDER,
        titleId: source.titleId,
        eventDate: utcMidnight(source.date),
        payload: { ...source.payload, daysBefore },
        dedupeKey: reminderDedupeKey(source.ref, source.date, daysBefore),
      });
    }
  }

  let reminders = 0;
  for (let i = 0; i < data.length; i += INSERT_CHUNK_SIZE) {
    const created = await prisma.notification.createMany({
      data: data.slice(i, i + INSERT_CHUNK_SIZE),
      skipDuplicates: true,
    });
    reminders += created.count;
  }
  return { dates: sources.length, reminders };
}
