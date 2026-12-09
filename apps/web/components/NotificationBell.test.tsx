import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AppNotification } from "@/lib/notifications";
import { mockWatchlistApi, requestsOf } from "@/test/watchlist-mock";

import { NotificationBell, POLL_INTERVAL_MS } from "./NotificationBell";

function notification(id: string, overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    id,
    type: "NEW_EPISODE",
    title: { id: "tv-1399", name: "Game of Thrones", type: "tv" },
    seasonNumber: 2,
    episodeNumber: 5,
    eventDate: "2026-12-05T00:00:00.000Z",
    previousDate: null,
    daysUntil: null,
    createdAt: "2026-12-05T08:00:00.000Z",
    readAt: null,
    ...overrides,
  };
}

const fixtures: AppNotification[] = [
  notification("n1", { type: "NEW_SEASON", seasonNumber: 3, episodeNumber: null }),
  notification("n2"),
  notification("n3", {
    type: "RELEASE_DATE",
    title: { id: "movie-603", name: "The Matrix", type: "movie" },
    eventDate: "2027-03-31T00:00:00.000Z",
  }),
  notification("n4", {
    type: "DATE_CHANGED",
    title: { id: "movie-603", name: "The Matrix", type: "movie" },
    eventDate: "2027-04-02T00:00:00.000Z",
    previousDate: "2027-03-31T00:00:00.000Z",
  }),
  notification("n5", { type: "REMINDER", daysUntil: 3 }),
  notification("n6", { type: "REMINDER", daysUntil: 0 }),
];

function api(
  options: { count?: number; notifications?: AppNotification[]; readAllStatus?: number } = {},
) {
  let count = options.count ?? 0;
  return mockWatchlistApi((request) => {
    if (request.method === "GET" && request.url === "/api/notifications/unread-count") {
      return { body: { count } };
    }
    if (request.method === "GET" && request.url === "/api/notifications?unread=1") {
      return { body: { notifications: options.notifications ?? [], nextCursor: null } };
    }
    if (request.method === "POST" && request.url === "/api/notifications/read-all") {
      const status = options.readAllStatus ?? 204;
      if (status === 204) {
        count = 0;
      }
      return { status };
    }
    if (request.method === "POST" && /^\/api\/notifications\/[^/]+\/read$/.test(request.url)) {
      return { status: 204 };
    }
    return { status: 404, body: { error: { code: "NOT_FOUND", message: "x" } } };
  });
}

function bellButton() {
  return screen.getByRole("button", { name: /Benachrichtigungen/ });
}

describe("NotificationBell", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("zeigt den Zähler der ungelesenen Benachrichtigungen", async () => {
    api({ count: 7 });
    render(<NotificationBell />);

    expect(await screen.findByTestId("notification-badge")).toHaveTextContent("7");
    expect(bellButton()).toHaveAccessibleName("Benachrichtigungen (7 ungelesen)");
  });

  it("zeigt ab 100 ungelesenen «99+»", async () => {
    api({ count: 100 });
    render(<NotificationBell />);

    expect(await screen.findByTestId("notification-badge")).toHaveTextContent("99+");
  });

  it("zeigt bei 0 keinen Zähler", async () => {
    const fetchMock = api({ count: 0 });
    render(<NotificationBell />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId("notification-badge")).not.toBeInTheDocument();
    expect(bellButton()).toHaveAccessibleName("Benachrichtigungen");
  });

  it("listet die ungelesenen Einträge mit deutschem Text je Typ", async () => {
    api({ count: fixtures.length, notifications: fixtures });
    render(<NotificationBell />);

    fireEvent.click(bellButton());
    const panel = await screen.findByRole("region", { name: "Benachrichtigungen" });
    const links = await within(panel).findAllByRole("link");

    expect(links.map((link) => link.textContent)).toEqual([
      "Neue Staffel: Game of Thrones – Staffel 3 am 5. Dezember 2026",
      "Neue Episode: Game of Thrones – Staffel 2, Episode 5 am 5. Dezember 2026",
      "Erscheinungstermin: The Matrix erscheint am 31. März 2027",
      "Terminänderung: The Matrix erscheint neu am 2. April 2027 (bisher 31. März 2027)",
      "Erinnerung: Game of Thrones erscheint in 3 Tagen",
      "Erinnerung: Game of Thrones erscheint heute",
    ]);
    expect(links[0]).toHaveAttribute("href", "/titles/tv-1399");
    expect(links[2]).toHaveAttribute("href", "/titles/movie-603");
  });

  it("markiert einen Eintrag beim Klick auf den Link als gelesen", async () => {
    const fetchMock = api({ count: 2, notifications: fixtures.slice(0, 2) });
    render(<NotificationBell />);
    expect(await screen.findByTestId("notification-badge")).toHaveTextContent("2");

    fireEvent.click(bellButton());
    const panel = await screen.findByRole("region", { name: "Benachrichtigungen" });
    const [first] = await within(panel).findAllByRole("link");
    fireEvent.click(first!);

    await waitFor(() =>
      expect(requestsOf(fetchMock)).toContainEqual({
        method: "POST",
        url: "/api/notifications/n1/read",
        body: undefined,
      }),
    );
    expect(screen.getByTestId("notification-badge")).toHaveTextContent("1");
  });

  it("zeigt den Leerzustand ohne ungelesene Benachrichtigungen", async () => {
    api({ count: 0, notifications: [] });
    render(<NotificationBell />);

    fireEvent.click(bellButton());

    expect(await screen.findByText("Keine ungelesenen Benachrichtigungen.")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Alle als gelesen markieren" }),
    ).not.toBeInTheDocument();
  });

  it("markiert alle als gelesen und setzt den Zähler auf 0", async () => {
    const fetchMock = api({ count: 2, notifications: fixtures.slice(0, 2) });
    render(<NotificationBell />);
    expect(await screen.findByTestId("notification-badge")).toHaveTextContent("2");

    fireEvent.click(bellButton());
    fireEvent.click(await screen.findByRole("button", { name: "Alle als gelesen markieren" }));

    expect(await screen.findByText("Keine ungelesenen Benachrichtigungen.")).toBeInTheDocument();
    expect(screen.queryByTestId("notification-badge")).not.toBeInTheDocument();
    expect(requestsOf(fetchMock)).toContainEqual({
      method: "POST",
      url: "/api/notifications/read-all",
      body: undefined,
    });
  });

  it("zeigt einen Fehler, wenn «Alle als gelesen» scheitert", async () => {
    api({ count: 1, notifications: fixtures.slice(0, 1), readAllStatus: 500 });
    render(<NotificationBell />);

    fireEvent.click(bellButton());
    fireEvent.click(await screen.findByRole("button", { name: "Alle als gelesen markieren" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Die Benachrichtigungen konnten nicht als gelesen markiert werden.",
    );
    expect(screen.getByTestId("notification-badge")).toHaveTextContent("1");
  });

  it("lädt den Zähler alle 60 s und beim Fensterfokus neu", async () => {
    vi.useFakeTimers();
    const fetchMock = api({ count: 1 });
    render(<NotificationBell />);
    const countCalls = () =>
      requestsOf(fetchMock).filter((r) => r.url === "/api/notifications/unread-count").length;

    await act(async () => {
      await Promise.resolve();
    });
    expect(countCalls()).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });
    expect(countCalls()).toBe(2);

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      await Promise.resolve();
    });
    expect(countCalls()).toBe(3);
  });
});
