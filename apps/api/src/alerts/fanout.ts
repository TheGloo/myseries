import { NotificationKind, type Prisma, type PrismaClient } from "@myseries/db";
import { utcDateKey } from "./dates.js";
import { loadTitleWatchers } from "./recipients.js";
import { eventTypeEnabled } from "./settings.js";

/** Anzahl ContentEvents pro Batch. */
export const FANOUT_BATCH_SIZE = 100;

export interface FanOutOptions {
  prisma: PrismaClient;
  batchSize?: number;
  /** Zeitpunkt für notifiedAt (Tests). */
  now?: () => Date;
  /** Bricht nach dem laufenden Batch ab. */
  signal?: AbortSignal;
}

export interface FanOutResult {
  /** Verarbeitete ContentEvents (notifiedAt gesetzt). */
  events: number;
  /** Neu erzeugte Notifications. */
  notifications: number;
}

/** Deduplizierungsschlüssel einer Notification zu einem ContentEvent. */
export function eventDedupeKey(eventId: string): string {
  return `event:${eventId}`;
}

const eventSelect = {
  id: true,
  titleId: true,
  type: true,
  releaseKind: true,
  seasonNumber: true,
  episodeNumber: true,
  eventDate: true,
  previousDate: true,
  detectedAt: true,
  title: { select: { name: true, type: true } },
  episode: { select: { name: true } },
} satisfies Prisma.ContentEventSelect;

type FanOutEvent = Prisma.ContentEventGetPayload<{ select: typeof eventSelect }>;

/** Anzeigedaten einer Notification zum Zeitpunkt der Erzeugung. */
export function eventPayload(event: FanOutEvent): Prisma.InputJsonObject {
  return {
    type: event.type,
    releaseKind: event.releaseKind,
    titleName: event.title.name,
    titleType: event.title.type,
    seasonNumber: event.seasonNumber,
    episodeNumber: event.episodeNumber,
    episodeName: event.episode?.name ?? null,
    date: event.eventDate ? utcDateKey(event.eventDate) : null,
    previousDate: event.previousDate ? utcDateKey(event.previousDate) : null,
  };
}

/**
 * Fan-out: erzeugt für alle offenen ContentEvents (notifiedAt = null) die Notifications und
 * setzt danach notifiedAt. Berechtigt ist ein User, wenn der Titel in einer seiner Watchlists
 * ist, der Titel schon vor dem Ereignis (früheste WatchlistItem.addedAt < detectedAt) dort war
 * und der Ereignistyp gemäss den effektiven Einstellungen aktiv ist. Pro User und Ereignis
 * entsteht höchstens eine Notification (dedupeKey event:{id}, skipDuplicates).
 */
export async function fanOutContentEvents(options: FanOutOptions): Promise<FanOutResult> {
  const { prisma, signal } = options;
  const batchSize = options.batchSize ?? FANOUT_BATCH_SIZE;
  const now = options.now ?? (() => new Date());
  const result: FanOutResult = { events: 0, notifications: 0 };

  while (!signal?.aborted) {
    const events = await prisma.contentEvent.findMany({
      where: { notifiedAt: null },
      select: eventSelect,
      orderBy: [{ detectedAt: "asc" }, { id: "asc" }],
      take: batchSize,
    });
    if (events.length === 0) {
      break;
    }

    const watchers = await loadTitleWatchers(
      prisma,
      events.map((event) => event.titleId),
    );

    const data: Prisma.NotificationCreateManyInput[] = [];
    for (const event of events) {
      const payload = eventPayload(event);
      for (const watcher of watchers.get(event.titleId) ?? []) {
        if (watcher.firstAddedAt >= event.detectedAt) {
          continue;
        }
        if (!eventTypeEnabled(watcher.settings, event.type)) {
          continue;
        }
        data.push({
          userId: watcher.userId,
          kind: NotificationKind.CONTENT_EVENT,
          contentEventId: event.id,
          titleId: event.titleId,
          eventDate: event.eventDate,
          payload,
          dedupeKey: eventDedupeKey(event.id),
        });
      }
    }

    const [created] = await prisma.$transaction([
      prisma.notification.createMany({ data, skipDuplicates: true }),
      prisma.contentEvent.updateMany({
        where: { id: { in: events.map((event) => event.id) }, notifiedAt: null },
        data: { notifiedAt: now() },
      }),
    ]);
    result.events += events.length;
    result.notifications += created.count;

    if (events.length < batchSize) {
      break;
    }
  }
  return result;
}
