import { EmailDeliveryStatus, type Prisma, type PrismaClient } from "@myseries/db";
import type { Env } from "../env.js";
import { escapeHtml } from "../mail/html.js";
import { createMailerFromEnv, type MailMessage, type Mailer } from "../mail/mailer.js";
import {
  notificationSelect,
  toNotificationView,
  type NotificationView,
} from "../notifications/routes.js";
import {
  createUnsubscribeToken,
  resolveUnsubscribeSecret,
  unsubscribeLink,
} from "./unsubscribe.js";

/** Höchstzahl Versandversuche pro Notification; danach bleibt sie nur in der App sichtbar. */
export const EMAIL_MAX_ATTEMPTS = 3;

/** Notifications, die älter sind, werden nicht mehr per Mail verschickt. */
export const EMAIL_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Länge der im Versandprotokoll gespeicherten Fehlermeldung. */
const MAX_ERROR_LENGTH = 500;

export interface AlertEmailConfig {
  mailer: Mailer;
  /** WEB_URL: Basis für Titel-, Einstellungs- und Abmeldelinks. */
  webUrl: string;
  /** ALERTS_UNSUBSCRIBE_SECRET (bzw. Entwicklungsschlüssel). */
  unsubscribeSecret: string;
}

/** Mail-Konfiguration für Worker und CLI aus der Umgebung (MAIL_TRANSPORT, WEB_URL, Secret). */
export function alertEmailConfigFromEnv(
  env: Parameters<typeof createMailerFromEnv>[0] &
    Pick<Env, "WEB_URL" | "ALERTS_UNSUBSCRIBE_SECRET">,
): AlertEmailConfig {
  return {
    mailer: createMailerFromEnv(env),
    webUrl: env.WEB_URL,
    unsubscribeSecret: resolveUnsubscribeSecret(env.ALERTS_UNSUBSCRIBE_SECRET),
  };
}

export interface SendAlertEmailsOptions extends AlertEmailConfig {
  prisma: PrismaClient;
  now?: () => Date;
  signal?: AbortSignal;
}

export interface AlertEmailSummary {
  /** Erfolgreich versendete Sammelmails. */
  sent: number;
  /** Fehlgeschlagene Sammelmails (Notifications bleiben offen). */
  failed: number;
  /** In erfolgreich versendeten Mails enthaltene Notifications. */
  notifications: number;
}

const pendingSelect = {
  ...notificationSelect,
  userId: true,
} as const satisfies Prisma.NotificationSelect;

/** Notifications, die noch per Mail verschickt werden sollen (ohne User-Filter). */
function pendingWhere(now: Date): Prisma.NotificationWhereInput {
  return {
    emailedAt: null,
    emailAttempts: { lt: EMAIL_MAX_ATTEMPTS },
    createdAt: { gt: new Date(now.getTime() - EMAIL_MAX_AGE_MS) },
    // E-Mail ist nur global steuerbar; ohne gespeicherte Einstellungen gilt der Default (an).
    user: {
      OR: [
        { alertPreferences: { is: null } },
        { alertPreferences: { is: { emailEnabled: true } } },
      ],
    },
  };
}

/**
 * Versendet pro User genau eine Sammelmail mit allen offenen Notifications (emailedAt=null,
 * weniger als 3 Versuche, jünger als 7 Tage, E-Mail aktiviert). Erfolg: EmailDelivery SENT und
 * emailedAt in einer Transaktion. Fehler: EmailDelivery FAILED und emailAttempts+1; die
 * Notifications bleiben für den nächsten Lauf offen. Läuft im Alerts-Lauf unter dem Advisory Lock.
 */
export async function sendAlertEmails(options: SendAlertEmailsOptions): Promise<AlertEmailSummary> {
  const { prisma, mailer, signal } = options;
  const now = options.now ?? (() => new Date());
  const summary: AlertEmailSummary = { sent: 0, failed: 0, notifications: 0 };

  const users = await prisma.notification.findMany({
    where: pendingWhere(now()),
    select: { userId: true },
    distinct: ["userId"],
    orderBy: { userId: "asc" },
  });

  for (const { userId } of users) {
    if (signal?.aborted) {
      break;
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, displayName: true },
    });
    const rows = await prisma.notification.findMany({
      where: { ...pendingWhere(now()), userId },
      select: pendingSelect,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    if (!user || rows.length === 0) {
      continue;
    }
    const ids = rows.map((row) => row.id);
    const message = buildAlertEmail({
      to: user.email,
      displayName: user.displayName,
      notifications: rows.map(toNotificationView),
      webUrl: options.webUrl,
      unsubscribeToken: createUnsubscribeToken(options.unsubscribeSecret, userId),
    });

    try {
      await mailer.send(message);
    } catch (error) {
      summary.failed += 1;
      await prisma.$transaction([
        prisma.emailDelivery.create({
          data: {
            userId,
            sentAt: now(),
            status: EmailDeliveryStatus.FAILED,
            error: describeError(error),
            notificationCount: ids.length,
          },
        }),
        prisma.notification.updateMany({
          where: { id: { in: ids }, emailedAt: null },
          data: { emailAttempts: { increment: 1 } },
        }),
      ]);
      continue;
    }

    const sentAt = now();
    await prisma.$transaction(async (tx) => {
      const delivery = await tx.emailDelivery.create({
        data: {
          userId,
          sentAt,
          status: EmailDeliveryStatus.SENT,
          notificationCount: ids.length,
        },
        select: { id: true },
      });
      await tx.notification.updateMany({
        where: { id: { in: ids }, emailedAt: null },
        data: { emailedAt: sentAt, emailDeliveryId: delivery.id },
      });
    });
    summary.sent += 1;
    summary.notifications += ids.length;
  }

  return summary;
}

/** Fehlerklasse und gekürzte Meldung für das Versandprotokoll (nie Mailinhalt oder Token). */
function describeError(error: unknown): string {
  const text =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : `Unbekannter Fehler (${typeof error})`;
  return text.slice(0, MAX_ERROR_LENGTH);
}

export interface AlertEmailInput {
  to: string;
  displayName: string;
  notifications: readonly NotificationView[];
  webUrl: string;
  unsubscribeToken: string;
}

interface TitleGroup {
  name: string;
  link: string;
  lines: string[];
}

const dateFormat = new Intl.DateTimeFormat("de-CH", {
  timeZone: "UTC",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function formatDate(iso: string | null): string {
  return iso === null ? "unbekannt" : dateFormat.format(new Date(iso));
}

function episodeLabel(view: NotificationView): string | null {
  if (view.seasonNumber !== null && view.episodeNumber !== null) {
    return `Staffel ${view.seasonNumber}, Episode ${view.episodeNumber}`;
  }
  if (view.seasonNumber !== null) {
    return `Staffel ${view.seasonNumber}`;
  }
  return null;
}

/** Einzeiliger Text zu einer Benachrichtigung (ohne Titelname, der steht in der Gruppe). */
export function describeNotification(view: NotificationView): string {
  const episode = episodeLabel(view);
  const on = view.eventDate === null ? "" : ` am ${formatDate(view.eventDate)}`;
  switch (view.type) {
    case "NEW_SEASON":
      return `Neue Staffel${view.seasonNumber === null ? "" : ` ${view.seasonNumber}`}${on}`;
    case "NEW_EPISODE":
      return `Neue Episode${episode === null ? "" : `: ${episode}`}${on}`;
    case "RELEASE_DATE":
      return `Termin bekannt${episode === null ? "" : ` (${episode})`}: ${formatDate(view.eventDate)}`;
    case "DATE_CHANGED":
      return `Termin geändert${episode === null ? "" : ` (${episode})`}: ${formatDate(
        view.previousDate,
      )} → ${formatDate(view.eventDate)}`;
    case "REMINDER": {
      const when =
        view.daysUntil === 0
          ? "heute"
          : view.daysUntil === 1
            ? "morgen"
            : view.daysUntil === null
              ? "bald"
              : `in ${view.daysUntil} Tagen`;
      return `Erinnerung: ${episode === null ? "Termin" : episode} ${when} (${formatDate(view.eventDate)})`;
    }
    default: {
      const unknownType: never = view.type;
      throw new Error(`Unbekannter Benachrichtigungstyp: ${String(unknownType)}`);
    }
  }
}

function groupByTitle(views: readonly NotificationView[], webUrl: string): TitleGroup[] {
  const groups = new Map<string, TitleGroup>();
  for (const view of views) {
    let group = groups.get(view.title.id);
    if (!group) {
      group = { name: view.title.name, link: `${webUrl}/titles/${view.title.id}`, lines: [] };
      groups.set(view.title.id, group);
    }
    group.lines.push(describeNotification(view));
  }
  return [...groups.values()];
}

/**
 * Sammelmail (Text und schlichtes HTML) mit Einträgen gruppiert nach Titel, Abmeldelink und
 * List-Unsubscribe-Header.
 */
export function buildAlertEmail(input: AlertEmailInput): MailMessage {
  const webUrl = input.webUrl.replace(/\/+$/, "");
  const groups = groupByTitle(input.notifications, webUrl);
  const unsubscribe = unsubscribeLink(webUrl, input.unsubscribeToken);
  const settings = `${webUrl}/einstellungen/benachrichtigungen`;
  const count = input.notifications.length;
  const first = groups[0];
  const subject =
    groups.length === 1 && first
      ? `MySeries: Neuigkeiten zu ${first.name}`
      : `MySeries: ${count} Neuigkeiten zu deinen Titeln`;

  const text = [
    `Hallo ${input.displayName}`,
    "",
    count === 1
      ? "Es gibt Neuigkeiten zu einem deiner Titel:"
      : "Es gibt Neuigkeiten zu deinen Titeln:",
    "",
    ...groups.flatMap((group) => [
      group.name,
      ...group.lines.map((line) => `- ${line}`),
      group.link,
      "",
    ]),
    "Du erhältst diese E-Mail, weil E-Mail-Benachrichtigungen in deinem MySeries-Konto aktiviert sind.",
    `Einstellungen: ${settings}`,
    `E-Mail-Benachrichtigungen abbestellen: ${unsubscribe}`,
  ].join("\n");

  const html = [
    `<p>Hallo ${escapeHtml(input.displayName)}</p>`,
    `<p>${count === 1 ? "Es gibt Neuigkeiten zu einem deiner Titel:" : "Es gibt Neuigkeiten zu deinen Titeln:"}</p>`,
    ...groups.map((group) =>
      [
        `<h2><a href="${escapeHtml(group.link)}">${escapeHtml(group.name)}</a></h2>`,
        "<ul>",
        ...group.lines.map((line) => `<li>${escapeHtml(line)}</li>`),
        "</ul>",
      ].join("\n"),
    ),
    "<p>Du erhältst diese E-Mail, weil E-Mail-Benachrichtigungen in deinem MySeries-Konto aktiviert sind.",
    `<a href="${escapeHtml(settings)}">Einstellungen</a> ·`,
    `<a href="${escapeHtml(unsubscribe)}">E-Mail-Benachrichtigungen abbestellen</a></p>`,
  ].join("\n");

  return {
    to: input.to,
    subject,
    text,
    html,
    headers: { "List-Unsubscribe": `<${unsubscribe}>` },
  };
}
