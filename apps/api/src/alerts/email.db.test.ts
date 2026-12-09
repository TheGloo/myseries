import { EmailDeliveryStatus, NotificationKind, TitleType, getPrisma } from "@myseries/db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryMailer, type MailMessage, type Mailer } from "../mail/mailer.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { EMAIL_MAX_ATTEMPTS, sendAlertEmails } from "./email.js";
import { createAlertsLock, runAlerts, type AlertsLogger } from "./run.js";
import { verifyUnsubscribeToken } from "./unsubscribe.js";

const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

const WEB_URL = "http://localhost:3000";
const SECRET = "test-secret-fuer-abmeldelinks-0123456789";
/** Eigener Lock-Schlüssel, damit Tests nicht mit einem echten Worker kollidieren. */
const TEST_LOCK_KEY = 990_000_300n;
const NOW = new Date("2026-12-09T08:00:00.000Z");
const now = () => NOW;

/** Mailer, der jeden Versand mit einem Fehler abbricht. */
class FailingMailer implements Mailer {
  attempts = 0;
  async send(_message: MailMessage): Promise<void> {
    this.attempts += 1;
    throw new Error("SMTP nicht erreichbar");
  }
}

async function createUser(username: string, emailEnabled?: boolean): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `${username}@example.com`,
      username,
      displayName: username,
      passwordHash: "!",
      alertPreferences: emailEnabled === undefined ? undefined : { create: { emailEnabled } },
    },
    select: { id: true },
  });
  return user.id;
}

let nextTmdbId = 1;

async function createTitle(name: string): Promise<{ id: string; tmdbId: number }> {
  return prisma.title.create({
    data: { tmdbId: nextTmdbId++, type: TitleType.TV, name, fetchedAt: NOW },
    select: { id: true, tmdbId: true },
  });
}

let nextNotification = 1;

async function createNotification(
  userId: string,
  titleId: string,
  options: { createdAt?: Date; emailAttempts?: number } = {},
): Promise<string> {
  const n = nextNotification++;
  const notification = await prisma.notification.create({
    data: {
      userId,
      titleId,
      kind: NotificationKind.REMINDER,
      eventDate: new Date("2026-12-10T00:00:00.000Z"),
      payload: { seasonNumber: 1, episodeNumber: n, daysBefore: 1 },
      dedupeKey: `test:${n}`,
      createdAt: options.createdAt ?? new Date(NOW.getTime() - 60_000),
      emailAttempts: options.emailAttempts ?? 0,
    },
    select: { id: true },
  });
  return notification.id;
}

function send(mailer: Mailer) {
  return sendAlertEmails({ prisma, mailer, webUrl: WEB_URL, unsubscribeSecret: SECRET, now });
}

describe.skipIf(!dbReady)("E-Mail-Sammelversand (mit Test-DB)", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("verschickt pro User genau eine Sammelmail und protokolliert den Versand", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob", true);
    const show = await createTitle("Serie A");
    const other = await createTitle("Serie B");
    await createNotification(alice, show.id);
    await createNotification(alice, show.id);
    await createNotification(alice, other.id);
    await createNotification(bob, other.id);
    const mailer = new MemoryMailer();

    const summary = await send(mailer);

    expect(summary).toEqual({ sent: 2, failed: 0, notifications: 4 });
    expect(mailer.sent.map((mail) => mail.to).sort()).toEqual([
      "alice@example.com",
      "bob@example.com",
    ]);
    const aliceMail = mailer.sent.find((mail) => mail.to === "alice@example.com");
    expect(aliceMail?.text).toContain(`${WEB_URL}/titles/tv-${show.tmdbId}`);
    expect(aliceMail?.text).toContain(`${WEB_URL}/titles/tv-${other.tmdbId}`);

    const deliveries = await prisma.emailDelivery.findMany({ where: { userId: alice } });
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]).toMatchObject({
      status: EmailDeliveryStatus.SENT,
      notificationCount: 3,
      error: null,
    });
    const notifications = await prisma.notification.findMany({ where: { userId: alice } });
    for (const notification of notifications) {
      expect(notification.emailedAt).toEqual(NOW);
      expect(notification.emailDeliveryId).toBe(deliveries[0]?.id);
      expect(notification.emailAttempts).toBe(0);
    }
  });

  it("enthält Abmeldelink und List-Unsubscribe-Header mit gültigem Token", async () => {
    const alice = await createUser("alice");
    await createNotification(alice, (await createTitle("Serie A")).id);
    const mailer = new MemoryMailer();

    await send(mailer);

    const mail = mailer.sent[0];
    const match = /\/email-abmelden\?token=([^\s>"]+)/.exec(mail?.text ?? "");
    const token = decodeURIComponent(match?.[1] ?? "");
    expect(verifyUnsubscribeToken(SECRET, token)).toBe(alice);
    expect(mail?.html).toContain(`${WEB_URL}/email-abmelden?token=`);
    expect(mail?.headers?.["List-Unsubscribe"]).toBe(
      `<${WEB_URL}/email-abmelden?token=${encodeURIComponent(token)}>`,
    );
  });

  it("verschickt keine Mail bei emailEnabled=false", async () => {
    const alice = await createUser("alice", false);
    await createNotification(alice, (await createTitle("Serie A")).id);
    const mailer = new MemoryMailer();

    expect(await send(mailer)).toEqual({ sent: 0, failed: 0, notifications: 0 });
    expect(mailer.sent).toHaveLength(0);
    expect(await prisma.emailDelivery.count()).toBe(0);
  });

  it("versendet im zweiten Lauf nichts erneut", async () => {
    const alice = await createUser("alice");
    await createNotification(alice, (await createTitle("Serie A")).id);
    const mailer = new MemoryMailer();

    await send(mailer);
    mailer.clear();
    expect(await send(mailer)).toEqual({ sent: 0, failed: 0, notifications: 0 });
    expect(mailer.sent).toHaveLength(0);
    expect(await prisma.emailDelivery.count()).toBe(1);
  });

  it("ignoriert Notifications, die älter als 7 Tage sind", async () => {
    const alice = await createUser("alice");
    const title = await createTitle("Serie A");
    await createNotification(alice, title.id, {
      createdAt: new Date(NOW.getTime() - 7 * 24 * 60 * 60 * 1000 - 1),
    });
    const mailer = new MemoryMailer();

    expect((await send(mailer)).sent).toBe(0);
  });

  it("protokolliert Versandfehler, versucht im nächsten Lauf erneut und nach 3 Versuchen nicht mehr", async () => {
    const alice = await createUser("alice");
    const id = await createNotification(alice, (await createTitle("Serie A")).id);
    const failing = new FailingMailer();

    expect(await send(failing)).toEqual({ sent: 0, failed: 1, notifications: 0 });
    const failed = await prisma.emailDelivery.findFirstOrThrow();
    expect(failed).toMatchObject({ status: EmailDeliveryStatus.FAILED, notificationCount: 1 });
    expect(failed.error).toContain("SMTP nicht erreichbar");
    let notification = await prisma.notification.findUniqueOrThrow({ where: { id } });
    expect(notification).toMatchObject({ emailedAt: null, emailAttempts: 1 });

    // Nächster Lauf: erneuter Versuch, diesmal erfolgreich.
    const mailer = new MemoryMailer();
    expect(await send(mailer)).toEqual({ sent: 1, failed: 0, notifications: 1 });
    notification = await prisma.notification.findUniqueOrThrow({ where: { id } });
    expect(notification.emailedAt).toEqual(NOW);

    // Zweite Notification scheitert dreimal; danach wird sie nicht mehr versucht.
    const second = await createNotification(alice, (await createTitle("Serie B")).id);
    for (let attempt = 1; attempt <= EMAIL_MAX_ATTEMPTS; attempt++) {
      expect((await send(failing)).failed).toBe(1);
    }
    expect(failing.attempts).toBe(1 + EMAIL_MAX_ATTEMPTS);
    expect(await send(failing)).toEqual({ sent: 0, failed: 0, notifications: 0 });
    expect(failing.attempts).toBe(1 + EMAIL_MAX_ATTEMPTS);
    expect(await send(mailer)).toEqual({ sent: 0, failed: 0, notifications: 0 });
    const exhausted = await prisma.notification.findUniqueOrThrow({ where: { id: second } });
    expect(exhausted).toMatchObject({ emailedAt: null, emailAttempts: EMAIL_MAX_ATTEMPTS });
    expect(
      await prisma.emailDelivery.count({ where: { status: EmailDeliveryStatus.FAILED } }),
    ).toBe(1 + EMAIL_MAX_ATTEMPTS);
  });

  it("läuft in runAlerts als dritter Schritt und loggt weder Token noch Secret", async () => {
    const alice = await createUser("alice");
    await createNotification(alice, (await createTitle("Serie A")).id);
    const mailer = new MemoryMailer();
    const logger: AlertsLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

    const result = await runAlerts({
      prisma,
      lock: createAlertsLock(prisma, { key: TEST_LOCK_KEY }),
      logger,
      now,
      email: { mailer, webUrl: WEB_URL, unsubscribeSecret: SECRET },
    });

    expect(result).toMatchObject({ status: "completed", emailsSent: 1, emailedNotifications: 1 });
    expect(mailer.sent).toHaveLength(1);
    const token = /token=([^\s>"]+)/.exec(mailer.sent[0]?.text ?? "")?.[1] ?? "";
    expect(token).not.toBe("");
    const logged = JSON.stringify([
      vi.mocked(logger.info).mock.calls,
      vi.mocked(logger.warn).mock.calls,
      vi.mocked(logger.error).mock.calls,
    ]);
    expect(logged).toContain("alerts.summary");
    expect(logged).not.toContain(token);
    expect(logged).not.toContain(SECRET);
  });
});
