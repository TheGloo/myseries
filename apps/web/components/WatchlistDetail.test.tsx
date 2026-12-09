import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  defaultList,
  itemFixture,
  mockWatchlistApi,
  otherList,
  requestsOf,
} from "@/test/watchlist-mock";

import { WatchlistDetail } from "./WatchlistDetail";

const items = [
  itemFixture("i1", "PLANNED", {
    name: "The Matrix",
    posterPath: "/matrix.jpg",
    releaseDate: "1999-03-31",
  }),
  itemFixture("i2", "WATCHING", { name: "Game of Thrones", type: "tv", tmdbId: 1399 }),
  itemFixture("i3", "WATCHED", { name: "Dune", tmdbId: 438631, releaseDate: "2021-09-15" }),
];

function renderDetail(filter: "all" | "PLANNED" | "WATCHING" | "WATCHED" = "all") {
  render(
    <WatchlistDetail
      watchlist={defaultList}
      items={items}
      lists={[defaultList, otherList]}
      filter={filter}
    />,
  );
}

function entryNames(): string[] {
  return within(screen.getByRole("list", { name: "Einträge" }))
    .getAllByRole("listitem")
    .map((row) => row.querySelector(".watchlist-item-name a")?.textContent ?? "");
}

describe("WatchlistDetail", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt alle Einträge mit Poster, Name, Jahr und Link auf die Titelseite", () => {
    renderDetail();

    expect(entryNames()).toEqual(["The Matrix", "Game of Thrones", "Dune"]);
    expect(screen.getByRole("link", { name: "The Matrix" })).toHaveAttribute(
      "href",
      "/titles/movie-603",
    );
    expect(screen.getByRole("link", { name: "Game of Thrones" })).toHaveAttribute(
      "href",
      "/titles/tv-1399",
    );
    expect(screen.getByText("(1999)")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Poster von The Matrix" })).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Kein Poster für Game of Thrones" }),
    ).toBeInTheDocument();
  });

  it("verlinkt die Filter über ?status= und markiert den aktiven", () => {
    renderDetail("WATCHED");

    const filter = screen.getByRole("navigation", { name: "Statusfilter" });
    expect(within(filter).getByRole("link", { name: "Alle" })).toHaveAttribute(
      "href",
      "/watchlists/wl-default",
    );
    expect(within(filter).getByRole("link", { name: "Geplant" })).toHaveAttribute(
      "href",
      "/watchlists/wl-default?status=planned",
    );
    expect(within(filter).getByRole("link", { name: "Gesehen" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it.each([
    ["PLANNED", ["The Matrix"]],
    ["WATCHING", ["Game of Thrones"]],
    ["WATCHED", ["Dune"]],
  ] as const)("zeigt mit Filter %s nur passende Einträge", (filter, expected) => {
    renderDetail(filter);
    expect(entryNames()).toEqual(expected);
  });

  it("ändert den Status per PATCH und blendet den Eintrag im Filter aus", async () => {
    const fetchMock = mockWatchlistApi(() => ({
      body: { item: { ...items[0], status: "WATCHED" } },
    }));
    renderDetail("PLANNED");

    fireEvent.change(screen.getByRole("combobox", { name: "Status von The Matrix" }), {
      target: { value: "WATCHED" },
    });

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Status von «The Matrix» geändert.",
    );
    expect(screen.queryByRole("link", { name: "The Matrix" })).not.toBeInTheDocument();
    expect(screen.getByText("Keine Einträge mit diesem Status.")).toBeInTheDocument();
    expect(requestsOf(fetchMock)).toEqual([
      {
        method: "PATCH",
        url: "/api/watchlists/wl-default/items/i1",
        body: { status: "WATCHED" },
      },
    ]);
  });

  it("verschiebt einen Eintrag in eine andere Liste", async () => {
    const fetchMock = mockWatchlistApi(() => ({
      body: { item: { ...items[1], watchlistId: "wl-2" } },
    }));
    renderDetail();

    const target = screen.getByRole("combobox", { name: "Ziel-Liste für Game of Thrones" });
    expect(
      within(target)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Wochenende"]);
    fireEvent.click(screen.getByRole("button", { name: "Game of Thrones verschieben" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "«Game of Thrones» nach «Wochenende» verschoben.",
    );
    expect(entryNames()).toEqual(["The Matrix", "Dune"]);
    expect(requestsOf(fetchMock)).toEqual([
      {
        method: "PATCH",
        url: "/api/watchlists/wl-default/items/i2",
        body: { watchlistId: "wl-2" },
      },
    ]);
  });

  it("zeigt 409 beim Verschieben verständlich an und behält den Eintrag", async () => {
    mockWatchlistApi(() => ({
      status: 409,
      body: { error: { code: "ALREADY_IN_WATCHLIST", message: "x" } },
    }));
    renderDetail();

    fireEvent.click(screen.getByRole("button", { name: "Dune verschieben" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Dieser Titel ist bereits in der gewählten Liste.",
    );
    expect(entryNames()).toContain("Dune");
  });

  it("entfernt einen Eintrag per DELETE", async () => {
    const fetchMock = mockWatchlistApi(() => ({ status: 204 }));
    renderDetail();

    fireEvent.click(screen.getByRole("button", { name: "The Matrix entfernen" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "«The Matrix» aus der Liste entfernt.",
    );
    expect(entryNames()).toEqual(["Game of Thrones", "Dune"]);
    expect(requestsOf(fetchMock)).toEqual([
      { method: "DELETE", url: "/api/watchlists/wl-default/items/i1", body: undefined },
    ]);
  });

  it("zeigt bei leerer Liste einen Hinweis", () => {
    render(<WatchlistDetail watchlist={otherList} items={[]} lists={[otherList]} filter="all" />);
    expect(screen.getByText(/Diese Liste ist noch leer/)).toBeInTheDocument();
  });
});
