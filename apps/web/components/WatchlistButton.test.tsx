import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  defaultList,
  itemFixture,
  type MockRequest,
  mockWatchlistApi,
  otherList,
  requestsOf,
} from "@/test/watchlist-mock";

import { WatchlistButton } from "./WatchlistButton";

function api(
  onPost: (request: MockRequest) => { status?: number; body?: unknown },
  memberships: unknown[] = [],
) {
  return mockWatchlistApi((request) => {
    if (request.method === "GET" && request.url === "/api/watchlists") {
      return { body: { watchlists: [otherList, defaultList] } };
    }
    if (request.method === "GET" && request.url === "/api/titles/movie-603/watchlist-membership") {
      return { body: { titleId: "movie-603", memberships } };
    }
    return onPost(request);
  });
}

describe("WatchlistButton", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt nicht eingeloggt nur einen Link zum Login", () => {
    const fetchMock = api(() => ({ status: 500 }));
    render(<WatchlistButton titlePublicId="movie-603" loggedIn={false} />);

    expect(screen.getByRole("link", { name: "Melde dich an" })).toHaveAttribute(
      "href",
      "/login?next=%2Ftitles%2Fmovie-603",
    );
    expect(screen.queryByRole("button", { name: "Zur Watchlist" })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("wählt die Standardliste vor und zeigt bestehende Mitgliedschaften", async () => {
    api(
      () => ({ status: 500 }),
      [
        {
          watchlistId: "wl-2",
          watchlistName: "Wochenende",
          isDefault: false,
          itemId: "i9",
          status: "WATCHING",
        },
      ],
    );
    render(<WatchlistButton titlePublicId="movie-603" loggedIn />);

    const memberships = await screen.findByRole("list", { name: "Bereits in deinen Listen" });
    expect(memberships).toHaveTextContent("In Wochenende (Läuft)");
    expect(within(memberships).getByRole("link", { name: "Wochenende" })).toHaveAttribute(
      "href",
      "/watchlists/wl-2",
    );
    expect(screen.getByLabelText("Liste")).toHaveValue("wl-default");
    expect(screen.getByLabelText("Status")).toHaveValue("PLANNED");
  });

  it("fügt den Titel hinzu und zeigt danach die Mitgliedschaft", async () => {
    const fetchMock = api(() => ({
      status: 201,
      body: { item: itemFixture("i1", "WATCHED", { name: "The Matrix" }) },
    }));
    render(<WatchlistButton titlePublicId="movie-603" loggedIn />);

    expect(
      await screen.findByText("Dieser Titel ist noch in keiner deiner Listen."),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "WATCHED" } });
    fireEvent.click(screen.getByRole("button", { name: "Zur Watchlist" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Zu «Meine Watchlist» hinzugefügt.",
    );
    expect(screen.getByRole("list", { name: "Bereits in deinen Listen" })).toHaveTextContent(
      "In Meine Watchlist (Gesehen)",
    );
    const post = requestsOf(fetchMock).find((request) => request.method === "POST");
    expect(post).toEqual({
      method: "POST",
      url: "/api/watchlists/wl-default/items",
      body: { titleId: "movie-603", status: "WATCHED" },
    });
  });

  it("zeigt 409 (bereits in der Liste) verständlich an", async () => {
    api(() => ({
      status: 409,
      body: { error: { code: "ALREADY_IN_WATCHLIST", message: "x" } },
    }));
    render(<WatchlistButton titlePublicId="movie-603" loggedIn />);

    fireEvent.change(await screen.findByLabelText("Liste"), { target: { value: "wl-2" } });
    fireEvent.click(screen.getByRole("button", { name: "Zur Watchlist" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Dieser Titel ist bereits in der gewählten Liste.",
    );
  });

  it("zeigt bei abgelaufener Session den Login-Link", async () => {
    mockWatchlistApi(() => ({ status: 401, body: { error: { code: "UNAUTHENTICATED" } } }));
    render(<WatchlistButton titlePublicId="movie-603" loggedIn />);

    expect(await screen.findByRole("link", { name: "Melde dich an" })).toBeInTheDocument();
  });

  it("zeigt einen Fehler, wenn die Listen nicht geladen werden können", async () => {
    mockWatchlistApi(() => ({ status: 500, body: { error: { code: "INTERNAL_ERROR" } } }));
    render(<WatchlistButton titlePublicId="movie-603" loggedIn />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Deine Watchlists konnten nicht geladen werden.",
    );
  });
});
