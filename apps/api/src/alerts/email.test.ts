import { describe, expect, it } from "vitest";
import type { NotificationView } from "../notifications/routes.js";
import { buildAlertEmail, describeNotification } from "./email.js";

const WEB_URL = "http://localhost:3000";

function view(overrides: Partial<NotificationView> = {}): NotificationView {
  return {
    id: "n1",
    type: "NEW_EPISODE",
    title: { id: "tv-1399", name: "Testserie", type: "tv" },
    seasonNumber: 2,
    episodeNumber: 3,
    eventDate: "2026-12-10T00:00:00.000Z",
    previousDate: null,
    daysUntil: null,
    createdAt: "2026-12-09T08:00:00.000Z",
    readAt: null,
    ...overrides,
  };
}

describe("describeNotification", () => {
  it("beschreibt alle Typen", () => {
    expect(describeNotification(view())).toBe("Neue Episode: Staffel 2, Episode 3 am 10.12.2026");
    expect(describeNotification(view({ type: "NEW_SEASON", episodeNumber: null }))).toBe(
      "Neue Staffel 2 am 10.12.2026",
    );
    expect(
      describeNotification(view({ type: "RELEASE_DATE", seasonNumber: null, episodeNumber: null })),
    ).toBe("Termin bekannt: 10.12.2026");
    expect(
      describeNotification(
        view({
          type: "DATE_CHANGED",
          seasonNumber: null,
          episodeNumber: null,
          previousDate: "2026-11-01T00:00:00.000Z",
        }),
      ),
    ).toBe("Termin geändert: 01.11.2026 → 10.12.2026");
    expect(describeNotification(view({ type: "REMINDER", daysUntil: 0 }))).toBe(
      "Erinnerung: Staffel 2, Episode 3 heute (10.12.2026)",
    );
    expect(
      describeNotification(
        view({ type: "REMINDER", daysUntil: 3, seasonNumber: null, episodeNumber: null }),
      ),
    ).toBe("Erinnerung: Termin in 3 Tagen (10.12.2026)");
  });
});

describe("buildAlertEmail", () => {
  const token = "ckuser123.c2lnbmF0dXI";

  it("gruppiert nach Titel und enthält Links, Abmeldelink und List-Unsubscribe", () => {
    const mail = buildAlertEmail({
      to: "alice@example.com",
      displayName: "Alice",
      webUrl: `${WEB_URL}/`,
      unsubscribeToken: token,
      notifications: [
        view({ id: "a" }),
        view({
          id: "b",
          title: { id: "movie-7", name: "Film <7>", type: "movie" },
          type: "RELEASE_DATE",
          seasonNumber: null,
          episodeNumber: null,
        }),
        view({ id: "c", episodeNumber: 4 }),
      ],
    });

    const link = `${WEB_URL}/email-abmelden?token=${token}`;
    expect(mail.to).toBe("alice@example.com");
    expect(mail.subject).toBe("MySeries: 3 Neuigkeiten zu deinen Titeln");
    expect(mail.headers).toEqual({ "List-Unsubscribe": `<${link}>` });
    expect(mail.text).toContain(link);
    expect(mail.text).toContain(
      [
        "Testserie",
        "- Neue Episode: Staffel 2, Episode 3 am 10.12.2026",
        "- Neue Episode: Staffel 2, Episode 4 am 10.12.2026",
        `${WEB_URL}/titles/tv-1399`,
      ].join("\n"),
    );
    expect(mail.text).toContain(
      `Film <7>\n- Termin bekannt: 10.12.2026\n${WEB_URL}/titles/movie-7`,
    );
    expect(mail.html).toContain(`<a href="${WEB_URL}/titles/movie-7">Film &lt;7&gt;</a>`);
    expect(mail.html).toContain(`href="${link}"`);
    expect(mail.html).not.toContain("<7>");
  });

  it("nennt bei einem einzigen Titel den Titel im Betreff", () => {
    const mail = buildAlertEmail({
      to: "alice@example.com",
      displayName: "Alice",
      webUrl: WEB_URL,
      unsubscribeToken: token,
      notifications: [view()],
    });
    expect(mail.subject).toBe("MySeries: Neuigkeiten zu Testserie");
  });
});
