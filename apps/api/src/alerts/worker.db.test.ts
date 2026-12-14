import {
  ContentEventType,
  NotificationKind,
  TitleType,
  getPrisma,
  type Prisma,
} from "@myseries/db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { fanOutContentEvents } from "./fanout.js";
import { createDueReminders } from "./reminders.js";
import { createAlertsLock, runAlerts, type AlertsLogger } from "./run.js";

const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

/** Eigener Lock-Schlüssel, damit Tests nicht mit einem echten Worker kollidieren. */
const TEST_LOCK_KEY = 990_000_200n;

const TIME_ZONE = "Europe/Zurich";

const at = (iso: string) => new Date(iso);
const clock = (iso: string) => () => at(iso);
const day = (key: string) => at(`${key}T00:00:00.000Z`);

function silentLogger(): AlertsLogger & { info: ReturnType<typeof vi.fn> } {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

async function createUser(
  username: string,
  prefs?: Partial<Prisma.UserAlertPreferencesCreateWithoutUserInput>,
): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `${username}@example.com`,
      username,
      displayName: username,
      passwordHash: "!",
      watchlists: { create: { name: "Meine Watchlist", isDefault: true } },
      alertPreferences: prefs ? { create: prefs } : undefined,
    },
    select: { id: true },
  });
  return user.id;
}

/**
 * Fügt den Titel in die Liste `listName` des Users ein (legt die Liste bei Bedarf an). Alerts
 * sind pro Titel opt-in; mit `alerts: true` (Standard) schaltet der User sie für den Titel ein.
 */
async function addToList(
  userId: string,
  titleId: string,
  addedAt: Date,
  listName = "Meine Watchlist",
  { alerts = true }: { alerts?: boolean } = {},
): Promise<void> {
  const list = await prisma.watchlist.upsert({
    where: { userId_name: { userId, name: listName } },
    create: { userId, name: listName },
    update: {},
  });
  await prisma.watchlistItem.create({ data: { watchlistId: list.id, titleId, addedAt } });
  if (alerts) {
    await setTitleAlerts(userId, titleId, { enabled: true });
  }
}

/** Speichert die Alert-Einstellung des Users für den Titel (wie PUT /titles/:id/alert-settings). */
async function setTitleAlerts(
  userId: string,
  titleId: string,
  data: Omit<Prisma.TitleAlertSettingUncheckedCreateInput, "userId" | "titleId">,
) {
  return prisma.titleAlertSetting.upsert({
    where: { userId_titleId: { userId, titleId } },
    create: { userId, titleId, ...data },
    update: data,
  });
}

let nextTmdbId = 1;

async function createShow(name = "Testserie"): Promise<{ titleId: string; seasonId: string }> {
  const title = await prisma.title.create({
    data: {
      tmdbId: nextTmdbId++,
      type: TitleType.TV,
      name,
      fetchedAt: new Date(),
      seasons: { create: { seasonNumber: 1, name: "Staffel 1", episodeCount: 10 } },
    },
    select: { id: true, seasons: { select: { id: true } } },
  });
  return { titleId: title.id, seasonId: title.seasons[0]?.id ?? "" };
}

async function createEpisode(seasonId: string, episodeNumber: number, airDate: Date | null) {
  return prisma.episode.create({
    data: { seasonId, episodeNumber, name: `Folge ${episodeNumber}`, airDate },
    select: { id: true },
  });
}

async function createEvent(
  titleId: string,
  type: ContentEventType,
  detectedAt: Date,
  extra: Partial<Prisma.ContentEventUncheckedCreateInput> = {},
): Promise<string> {
  const event = await prisma.contentEvent.create({
    data: {
      titleId,
      type,
      detectedAt,
      dedupeKey: `test:${type}:${detectedAt.toISOString()}:${Math.random()}`,
      ...extra,
    },
    select: { id: true },
  });
  return event.id;
}

const ADDED = at("2026-12-01T10:00:00.000Z");
const DETECTED = at("2026-12-05T10:00:00.000Z");

describe.skipIf(!dbReady)("Alerts-Worker (mit Test-DB)", () => {
  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  afterAll(async () => {
    if (dbReady) {
      await resetDatabase(prisma);
    }
  });

  describe("Fan-out ContentEvent → Notification", () => {
    it("erzeugt genau eine Notification pro berechtigtem User mit Payload und setzt notifiedAt", async () => {
      const { titleId, seasonId } = await createShow("Severance");
      const episode = await createEpisode(seasonId, 3, day("2026-12-12"));
      const alice = await createUser("alice");
      const bob = await createUser("bob");
      const carol = await createUser("carol"); // Titel nicht in der Watchlist
      await addToList(alice, titleId, ADDED);
      await addToList(bob, titleId, ADDED);
      const eventId = await createEvent(titleId, ContentEventType.NEW_EPISODE, DETECTED, {
        seasonNumber: 1,
        episodeNumber: 3,
        episodeId: episode.id,
        eventDate: day("2026-12-12"),
      });

      const result = await fanOutContentEvents({
        prisma,
        now: clock("2026-12-05T11:00:00.000Z"),
      });

      expect(result).toEqual({ events: 1, notifications: 2 });
      const notifications = await prisma.notification.findMany({ orderBy: { userId: "asc" } });
      expect(notifications.map((n) => n.userId).sort()).toEqual([alice, bob].sort());
      expect(notifications.some((n) => n.userId === carol)).toBe(false);
      for (const notification of notifications) {
        expect(notification).toMatchObject({
          kind: NotificationKind.CONTENT_EVENT,
          contentEventId: eventId,
          titleId,
          dedupeKey: `event:${eventId}`,
          eventDate: day("2026-12-12"),
        });
        expect(notification.payload).toMatchObject({
          type: "NEW_EPISODE",
          titleName: "Severance",
          seasonNumber: 1,
          episodeNumber: 3,
          episodeName: "Folge 3",
          date: "2026-12-12",
        });
      }
      const event = await prisma.contentEvent.findUniqueOrThrow({ where: { id: eventId } });
      expect(event.notifiedAt).toEqual(at("2026-12-05T11:00:00.000Z"));
    });

    it("erzeugt keine Notification, wenn der Titel in keiner Watchlist ist", async () => {
      const { titleId } = await createShow();
      await createUser("alice");
      const eventId = await createEvent(titleId, ContentEventType.NEW_SEASON, DETECTED);

      expect(await fanOutContentEvents({ prisma })).toEqual({ events: 1, notifications: 0 });
      const event = await prisma.contentEvent.findUniqueOrThrow({ where: { id: eventId } });
      expect(event.notifiedAt).not.toBeNull();
    });

    it("erzeugt keine Notification, wenn der Titel erst nach dem Ereignis hinzugefügt wurde", async () => {
      const { titleId } = await createShow();
      const alice = await createUser("alice");
      await addToList(alice, titleId, at("2026-12-06T10:00:00.000Z"));
      await createEvent(titleId, ContentEventType.NEW_EPISODE, DETECTED);

      expect(await fanOutContentEvents({ prisma })).toEqual({ events: 1, notifications: 0 });
    });

    it("massgebend ist der früheste Eintrag über alle Listen", async () => {
      const { titleId } = await createShow();
      const alice = await createUser("alice");
      await addToList(alice, titleId, at("2026-12-06T10:00:00.000Z"));
      await addToList(alice, titleId, ADDED, "Favoriten");
      await createEvent(titleId, ContentEventType.NEW_EPISODE, DETECTED);

      expect(await fanOutContentEvents({ prisma })).toEqual({ events: 1, notifications: 1 });
    });

    it("erzeugt keine Notification, wenn der Titel-Alert ausgeschaltet ist", async () => {
      const { titleId } = await createShow();
      const alice = await createUser("alice");
      const bob = await createUser("bob");
      await addToList(alice, titleId, ADDED);
      await addToList(bob, titleId, ADDED);
      await setTitleAlerts(alice, titleId, { enabled: false });
      await createEvent(titleId, ContentEventType.NEW_SEASON, DETECTED);

      expect(await fanOutContentEvents({ prisma })).toEqual({ events: 1, notifications: 1 });
      const notifications = await prisma.notification.findMany();
      expect(notifications.map((n) => n.userId)).toEqual([bob]);
    });

    it("erzeugt keine Notification ohne eingeschaltete Titel-Alerts (Standard: aus)", async () => {
      const { titleId } = await createShow();
      const alice = await createUser("alice");
      const bob = await createUser("bob");
      await addToList(alice, titleId, ADDED, "Meine Watchlist", { alerts: false });
      await addToList(bob, titleId, ADDED);
      await createEvent(titleId, ContentEventType.NEW_SEASON, DETECTED);

      expect(await fanOutContentEvents({ prisma })).toEqual({ events: 1, notifications: 1 });
      const notifications = await prisma.notification.findMany();
      expect(notifications.map((n) => n.userId)).toEqual([bob]);
    });

    it.each([
      [ContentEventType.NEW_SEASON, "newSeason"],
      [ContentEventType.NEW_EPISODE, "newEpisode"],
      [ContentEventType.RELEASE_DATE, "releaseDate"],
      [ContentEventType.DATE_CHANGED, "releaseDate"],
    ] as const)(
      "erzeugt keine Notification für %s, wenn %s global deaktiviert ist",
      async (type, flag) => {
        const { titleId } = await createShow();
        const off = await createUser("off", { [flag]: false });
        const on = await createUser("on");
        await addToList(off, titleId, ADDED);
        await addToList(on, titleId, ADDED);
        await createEvent(titleId, type, DETECTED);

        expect(await fanOutContentEvents({ prisma })).toEqual({ events: 1, notifications: 1 });
        const notifications = await prisma.notification.findMany();
        expect(notifications.map((n) => n.userId)).toEqual([on]);
      },
    );

    it("berücksichtigt Typ-Overrides pro Titel", async () => {
      const { titleId } = await createShow();
      const alice = await createUser("alice", { newSeason: false });
      const bob = await createUser("bob");
      await addToList(alice, titleId, ADDED);
      await addToList(bob, titleId, ADDED);
      // alice: global aus, für den Titel an; bob: global an, für den Titel aus
      await setTitleAlerts(alice, titleId, { newSeason: true });
      await setTitleAlerts(bob, titleId, { newSeason: false });
      await createEvent(titleId, ContentEventType.NEW_SEASON, DETECTED);

      await fanOutContentEvents({ prisma });
      const notifications = await prisma.notification.findMany();
      expect(notifications.map((n) => n.userId)).toEqual([alice]);
    });

    it("User mit dem Titel in zwei Listen erhält genau eine Notification", async () => {
      const { titleId } = await createShow();
      const alice = await createUser("alice");
      await addToList(alice, titleId, ADDED);
      await addToList(alice, titleId, ADDED, "Favoriten");
      await createEvent(titleId, ContentEventType.NEW_EPISODE, DETECTED);

      expect(await fanOutContentEvents({ prisma })).toEqual({ events: 1, notifications: 1 });
      expect(await prisma.notification.count({ where: { userId: alice } })).toBe(1);
    });

    it("ein wiederholter Lauf erzeugt nichts, auch nicht bei zurückgesetztem notifiedAt", async () => {
      const { titleId } = await createShow();
      const alice = await createUser("alice");
      await addToList(alice, titleId, ADDED);
      await createEvent(titleId, ContentEventType.NEW_EPISODE, DETECTED);

      expect(await fanOutContentEvents({ prisma })).toEqual({ events: 1, notifications: 1 });
      expect(await fanOutContentEvents({ prisma })).toEqual({ events: 0, notifications: 0 });

      await prisma.contentEvent.updateMany({ data: { notifiedAt: null } });
      expect(await fanOutContentEvents({ prisma })).toEqual({ events: 1, notifications: 0 });
      expect(await prisma.notification.count()).toBe(1);
    });

    it("verarbeitet alle offenen Ereignisse in mehreren Batches", async () => {
      const { titleId } = await createShow();
      const alice = await createUser("alice");
      await addToList(alice, titleId, ADDED);
      for (let i = 0; i < 5; i++) {
        await createEvent(titleId, ContentEventType.NEW_EPISODE, DETECTED);
      }

      expect(await fanOutContentEvents({ prisma, batchSize: 2 })).toEqual({
        events: 5,
        notifications: 5,
      });
      expect(await prisma.contentEvent.count({ where: { notifiedAt: null } })).toBe(0);
    });
  });

  describe("Erinnerungen", () => {
    /** Serie mit einer Episode am 2026-12-20 in der Watchlist eines Users. */
    async function setup(
      prefs: Partial<Prisma.UserAlertPreferencesCreateWithoutUserInput> = {
        reminderDaysBefore: 3,
      },
    ) {
      const { titleId, seasonId } = await createShow("Andor");
      const episode = await createEpisode(seasonId, 1, day("2026-12-20"));
      const userId = await createUser("alice", prefs);
      await addToList(userId, titleId, ADDED);
      return { titleId, episodeId: episode.id, userId };
    }

    const remind = (iso: string) =>
      createDueReminders({ prisma, timeZone: TIME_ZONE, now: clock(iso) });

    it("daysBefore=3: an T-4 keine, an T-3 genau eine, an T-2 keine weitere", async () => {
      const { titleId, episodeId, userId } = await setup();

      expect((await remind("2026-12-16T12:00:00.000Z")).reminders).toBe(0);
      expect((await remind("2026-12-17T12:00:00.000Z")).reminders).toBe(1);
      expect((await remind("2026-12-17T18:00:00.000Z")).reminders).toBe(0);
      expect((await remind("2026-12-18T12:00:00.000Z")).reminders).toBe(0);

      const notifications = await prisma.notification.findMany();
      expect(notifications).toHaveLength(1);
      expect(notifications[0]).toMatchObject({
        userId,
        titleId,
        kind: NotificationKind.REMINDER,
        contentEventId: null,
        eventDate: day("2026-12-20"),
        dedupeKey: `reminder:episode:${episodeId}:2026-12-20:3`,
      });
      expect(notifications[0]?.payload).toMatchObject({
        releaseKind: "EPISODE_AIR",
        titleName: "Andor",
        seasonNumber: 1,
        episodeNumber: 1,
        date: "2026-12-20",
        daysBefore: 3,
      });
    });

    it("holt eine verpasste Erinnerung innerhalb des Fensters nach (T-2)", async () => {
      await setup();
      expect((await remind("2026-12-18T12:00:00.000Z")).reminders).toBe(1);
    });

    it("daysBefore=0: Erinnerung am Termin, nicht am Vortag", async () => {
      await setup({ reminderDaysBefore: 0 });
      expect((await remind("2026-12-19T12:00:00.000Z")).reminders).toBe(0);
      expect((await remind("2026-12-20T08:00:00.000Z")).reminders).toBe(1);
      expect((await remind("2026-12-20T20:00:00.000Z")).reminders).toBe(0);
    });

    it("erzeugt nichts, wenn Erinnerungen aus sind (global, per Titel oder Titel-Alert aus)", async () => {
      const { titleId, userId } = await setup({ reminderDaysBefore: null });
      expect((await remind("2026-12-17T12:00:00.000Z")).reminders).toBe(0);

      await prisma.userAlertPreferences.update({
        where: { userId },
        data: { reminderDaysBefore: 3 },
      });
      const setting = await setTitleAlerts(userId, titleId, {
        reminderOverride: true,
        reminderDaysBefore: null,
      });
      expect((await remind("2026-12-17T12:00:00.000Z")).reminders).toBe(0);

      await prisma.titleAlertSetting.update({
        where: { id: setting.id },
        data: { reminderOverride: false, enabled: false },
      });
      expect((await remind("2026-12-17T12:00:00.000Z")).reminders).toBe(0);
      expect(await prisma.notification.count()).toBe(0);
    });

    it("Zeitzonen-Grenze: 23:30 UTC zählt in Europe/Zurich schon als nächster Tag", async () => {
      await setup();
      // 2026-12-16 22:30 UTC = 23:30 in Zürich (T-4): noch nicht fällig
      expect((await remind("2026-12-16T22:30:00.000Z")).reminders).toBe(0);
      // 2026-12-16 23:30 UTC = 2026-12-17 00:30 in Zürich (T-3): fällig
      expect((await remind("2026-12-16T23:30:00.000Z")).reminders).toBe(1);
    });

    it("Zeitzonen-Grenze: am Termin um 23:30 UTC ist der Termin in Zürich vorbei", async () => {
      await setup({ reminderDaysBefore: 0 });
      expect((await remind("2026-12-20T23:30:00.000Z")).reminders).toBe(0);
      expect((await remind("2026-12-20T22:30:00.000Z")).reminders).toBe(1);
    });

    it("erzeugt nichts für vergangene Termine", async () => {
      await setup({ reminderDaysBefore: 30 });
      expect(await remind("2026-12-21T12:00:00.000Z")).toEqual({ dates: 0, reminders: 0 });
    });

    it("geänderter Termin ergibt eine neue Erinnerung", async () => {
      const { episodeId } = await setup();
      expect((await remind("2026-12-17T12:00:00.000Z")).reminders).toBe(1);

      await prisma.episode.update({
        where: { id: episodeId },
        data: { airDate: day("2026-12-22") },
      });
      expect((await remind("2026-12-18T12:00:00.000Z")).reminders).toBe(0);
      expect((await remind("2026-12-19T12:00:00.000Z")).reminders).toBe(1);

      const keys = (await prisma.notification.findMany()).map((n) => n.dedupeKey).sort();
      expect(keys).toEqual([
        `reminder:episode:${episodeId}:2026-12-20:3`,
        `reminder:episode:${episodeId}:2026-12-22:3`,
      ]);
    });

    it("erinnert an Kinostart und digitalen Termin von Filmen", async () => {
      const movie = await prisma.title.create({
        data: {
          tmdbId: nextTmdbId++,
          type: TitleType.MOVIE,
          name: "Testfilm",
          fetchedAt: new Date(),
          theatricalReleaseDate: day("2026-12-20"),
          digitalReleaseDate: day("2026-12-21"),
        },
      });
      const userId = await createUser("alice", { reminderDaysBefore: 3 });
      await addToList(userId, movie.id, ADDED);

      expect((await remind("2026-12-18T12:00:00.000Z")).reminders).toBe(2);
      const keys = (await prisma.notification.findMany()).map((n) => n.dedupeKey).sort();
      expect(keys).toEqual([
        `reminder:title:${movie.id}:digital:2026-12-21:3`,
        `reminder:title:${movie.id}:theatrical:2026-12-20:3`,
      ]);
    });

    it("ignoriert Titel, die in keiner Watchlist sind", async () => {
      const { seasonId } = await createShow();
      await createEpisode(seasonId, 1, day("2026-12-20"));
      await createUser("alice", { reminderDaysBefore: 3 });
      expect(await remind("2026-12-17T12:00:00.000Z")).toEqual({ dates: 0, reminders: 0 });
    });
  });

  describe("runAlerts", () => {
    it("führt Fan-out und Erinnerungen aus und loggt eine Zusammenfassung", async () => {
      const { titleId, seasonId } = await createShow();
      await createEpisode(seasonId, 1, day("2026-12-20"));
      const alice = await createUser("alice", { reminderDaysBefore: 3 });
      await addToList(alice, titleId, ADDED);
      await createEvent(titleId, ContentEventType.NEW_EPISODE, DETECTED);
      const logger = silentLogger();
      const afterNotifications = vi.fn(() => Promise.resolve());

      const result = await runAlerts({
        prisma,
        lock: createAlertsLock(prisma, { key: TEST_LOCK_KEY }),
        logger,
        timeZone: TIME_ZONE,
        now: clock("2026-12-17T12:00:00.000Z"),
        afterNotifications,
      });

      expect(result).toMatchObject({
        status: "completed",
        events: 1,
        eventNotifications: 1,
        reminderDates: 1,
        reminders: 1,
      });
      expect(afterNotifications).toHaveBeenCalledTimes(1);
      expect(logger.info).toHaveBeenCalledTimes(1);
      expect(logger.info).toHaveBeenCalledWith(
        expect.objectContaining({ event: "alerts.summary", events: 1, reminders: 1 }),
        "Alerts-Lauf abgeschlossen",
      );
    });

    it("überspringt einen parallelen Lauf per Advisory Lock", async () => {
      const { titleId } = await createShow();
      const alice = await createUser("alice");
      await addToList(alice, titleId, ADDED);
      await createEvent(titleId, ContentEventType.NEW_EPISODE, DETECTED);
      const logger = silentLogger();
      const run = () =>
        runAlerts({ prisma, lock: createAlertsLock(prisma, { key: TEST_LOCK_KEY }), logger });

      // Ein zweiter Lauf startet, während der erste den Lock (eigene Verbindung) hält.
      const holder = createAlertsLock(prisma, { key: TEST_LOCK_KEY });
      const outcome = await holder.run(() => run());

      expect(outcome).toEqual({ acquired: true, value: { status: "skipped" } });
      expect(logger.info).toHaveBeenCalledWith({ event: "alerts.skipped" }, expect.any(String));
      expect(await prisma.notification.count()).toBe(0);

      // Nach der Freigabe läuft der nächste Lauf normal.
      expect(await run()).toMatchObject({ status: "completed", eventNotifications: 1 });
    });

    it("bei zwei gleichzeitig gestarteten Läufen verarbeitet nur einer", async () => {
      const logger = silentLogger();
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let entered: () => void = () => undefined;
      const lockHeld = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const first = runAlerts({
        prisma,
        lock: createAlertsLock(prisma, { key: TEST_LOCK_KEY }),
        logger,
        afterNotifications: () => {
          entered();
          return gate;
        },
      });
      // Der Hook läuft innerhalb des Locks: ab hier hält der erste Lauf ihn sicher.
      await lockHeld;
      const second = await runAlerts({
        prisma,
        lock: createAlertsLock(prisma, { key: TEST_LOCK_KEY }),
        logger,
      });
      release();

      expect(second).toEqual({ status: "skipped" });
      expect(await first).toMatchObject({ status: "completed" });
    });
  });
});
