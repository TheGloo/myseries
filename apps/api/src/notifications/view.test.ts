import { NotificationKind, TitleType } from "@myseries/db";
import { describe, expect, it } from "vitest";
import {
  encodeCursor,
  listQuerySchema,
  notificationParamsSchema,
  toNotificationView,
} from "./routes.js";

type Row = Parameters<typeof toNotificationView>[0];

function row(overrides: Partial<Row> = {}): Row {
  return {
    id: "n1",
    kind: NotificationKind.CONTENT_EVENT,
    eventDate: null,
    payload: {},
    createdAt: new Date("2026-12-01T08:00:00.000Z"),
    readAt: null,
    title: { type: TitleType.TV, tmdbId: 1399, name: "Katalogname" },
    contentEvent: null,
    ...overrides,
  };
}

describe("toNotificationView", () => {
  it("nimmt Typ und Nummern aus dem ContentEvent, Titelname aus payload", () => {
    const view = toNotificationView(
      row({
        payload: { titleName: "Game of Thrones" },
        contentEvent: {
          type: "NEW_EPISODE",
          seasonNumber: 2,
          episodeNumber: 5,
          eventDate: new Date("2026-12-05T00:00:00.000Z"),
          previousDate: null,
        },
      }),
    );
    expect(view).toEqual({
      id: "n1",
      type: "NEW_EPISODE",
      title: { id: "tv-1399", name: "Game of Thrones", type: "tv" },
      seasonNumber: 2,
      episodeNumber: 5,
      eventDate: "2026-12-05T00:00:00.000Z",
      previousDate: null,
      daysUntil: null,
      createdAt: "2026-12-01T08:00:00.000Z",
      readAt: null,
    });
  });

  it("fällt ohne ContentEvent auf payload und Katalog zurück", () => {
    const view = toNotificationView(
      row({
        payload: {
          eventType: "DATE_CHANGED",
          eventDate: "2027-01-02T00:00:00.000Z",
          previousDate: "2026-12-24T00:00:00.000Z",
        },
        title: { type: TitleType.MOVIE, tmdbId: 603, name: "The Matrix" },
      }),
    );
    expect(view).toMatchObject({
      type: "DATE_CHANGED",
      title: { id: "movie-603", name: "The Matrix", type: "movie" },
      eventDate: "2027-01-02T00:00:00.000Z",
      previousDate: "2026-12-24T00:00:00.000Z",
    });
  });

  it("ignoriert ungültige payload-Felder", () => {
    const view = toNotificationView(row({ payload: { titleName: 42, seasonNumber: "x" } }));
    expect(view.title.name).toBe("Katalogname");
    expect(view.seasonNumber).toBeNull();
  });

  it("berechnet bei Erinnerungen die Tage bis zum Termin", () => {
    const inThreeDays = toNotificationView(
      row({ kind: NotificationKind.REMINDER, eventDate: new Date("2026-12-04T00:00:00.000Z") }),
    );
    expect(inThreeDays).toMatchObject({ type: "REMINDER", daysUntil: 3 });

    const today = toNotificationView(
      row({ kind: NotificationKind.REMINDER, eventDate: new Date("2026-12-01T00:00:00.000Z") }),
    );
    expect(today.daysUntil).toBe(0);

    const fromPayload = toNotificationView(
      row({ kind: NotificationKind.REMINDER, payload: { daysBefore: 7 } }),
    );
    expect(fromPayload.daysUntil).toBe(7);
  });
});

describe("Validierung", () => {
  it("liest unread und Cursor", () => {
    const createdAt = new Date("2026-12-01T08:00:00.000Z");
    const parsed = listQuerySchema.parse({ unread: "1", cursor: encodeCursor(createdAt, "abc") });
    expect(parsed).toEqual({ unread: true, cursor: { createdAt, id: "abc" } });
    expect(listQuerySchema.parse({ unread: "0" })).toEqual({ unread: false });
  });

  it("lehnt ungültige Werte ab", () => {
    expect(listQuerySchema.safeParse({ unread: "ja" }).success).toBe(false);
    expect(listQuerySchema.safeParse({ cursor: "kaputt" }).success).toBe(false);
    expect(
      listQuerySchema.safeParse({ cursor: Buffer.from("nodate|x").toString("base64url") }).success,
    ).toBe(false);
    expect(notificationParamsSchema.safeParse({ id: "a/b" }).success).toBe(false);
    expect(notificationParamsSchema.safeParse({ id: "" }).success).toBe(false);
  });
});
