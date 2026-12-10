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

/** Öffnet das Drei-Punkte-Menü eines Eintrags und liefert das Menü. */
function openMenu(name: string): HTMLElement {
  fireEvent.click(screen.getByRole("button", { name: `Aktionen für ${name}` }));
  return screen.getByRole("menu", { name: `Aktionen für ${name}` });
}

function entryNames(): string[] {
  return within(screen.getByRole("list", { name: "Einträge" }))
    .getAllByRole("listitem")
    .map((row) => {
      const href = within(row).getByRole("link").getAttribute("href");
      return items.find((item) => `/titles/${item.title.id}` === href)?.title.name ?? "";
    });
}

describe("WatchlistDetail", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt alle Einträge im Poster-Raster mit Poster, Name, Jahr, Status und Titel-Link", () => {
    renderDetail();

    expect(screen.getByText("3 Einträge")).toBeInTheDocument();
    expect(entryNames()).toEqual(["The Matrix", "Game of Thrones", "Dune"]);
    const rows = within(screen.getByRole("list", { name: "Einträge" })).getAllByRole("listitem");
    const matrix = within(rows[0]!).getByRole("link");
    expect(matrix).toHaveAttribute("href", "/titles/movie-603");
    expect(matrix).toHaveTextContent("The Matrix");
    expect(matrix).toHaveTextContent("1999");
    expect(within(matrix).getByRole("img", { name: "The Matrix" })).toBeInTheDocument();
    expect(within(matrix).getByText("Geplant")).toBeInTheDocument();

    const got = within(rows[1]!).getByRole("link");
    expect(got).toHaveAttribute("href", "/titles/tv-1399");
    expect(within(got).queryByRole("img")).not.toBeInTheDocument();
    expect(within(got).getByTestId("poster-placeholder")).toHaveTextContent("GO");
    expect(within(got).getByText("Läuft")).toBeInTheDocument();
    expect(within(rows[2]!).getByRole("link")).toHaveTextContent("Gesehen");
  });

  it("verlinkt die Filter-Chips über ?status= mit Anzahl und markiert den aktiven", () => {
    renderDetail("WATCHED");

    const filter = screen.getByRole("navigation", { name: "Statusfilter" });
    const links = within(filter).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Alle3", "/watchlists/wl-default"],
      ["Geplant1", "/watchlists/wl-default?status=planned"],
      ["Läuft1", "/watchlists/wl-default?status=watching"],
      ["Gesehen1", "/watchlists/wl-default?status=watched"],
    ]);
    expect(within(filter).getByRole("link", { name: /Gesehen/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(filter).getByRole("link", { name: /Alle/ })).not.toHaveAttribute("aria-current");
  });

  it("zeigt pro Eintrag ein Drei-Punkte-Menü ausserhalb des Titel-Links", () => {
    renderDetail();

    const rows = within(screen.getByRole("list", { name: "Einträge" })).getAllByRole("listitem");
    const button = within(rows[0]!).getByRole("button", { name: "Aktionen für The Matrix" });
    expect(within(rows[0]!).getByRole("link")).not.toContainElement(button);
    expect(button).toHaveAttribute("aria-haspopup", "menu");
    expect(button).toHaveAttribute("aria-expanded", "false");
    // Keine Bedienelemente mehr unter dem Poster: die Optionen erscheinen erst im Menü.
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    const menu = openMenu("The Matrix");
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(
      within(menu)
        .getAllByRole("menuitemradio")
        .map((option) => [option.textContent, option.getAttribute("aria-checked")]),
    ).toEqual([
      ["Geplant", "true"],
      ["Läuft", "false"],
      ["Gesehen", "false"],
    ]);
    expect(within(menu).getByRole("group", { name: "Verschieben nach" })).toBeInTheDocument();
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((option) => option.textContent),
    ).toEqual(["Wochenende", "Entfernen"]);
  });

  it("zeigt «Verschieben nach» nur, wenn es andere Listen gibt", () => {
    render(
      <WatchlistDetail watchlist={defaultList} items={items} lists={[defaultList]} filter="all" />,
    );

    const menu = openMenu("Dune");
    expect(within(menu).queryByRole("group", { name: "Verschieben nach" })).not.toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Entfernen" })).toBeInTheDocument();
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

    fireEvent.click(within(openMenu("The Matrix")).getByRole("menuitemradio", { name: "Gesehen" }));

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Status von «The Matrix» geändert.",
    );
    expect(screen.queryByRole("link", { name: /The Matrix/ })).not.toBeInTheDocument();
    expect(screen.getByText("Keine Einträge mit diesem Status.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Filter zurücksetzen" })).toHaveAttribute(
      "href",
      "/watchlists/wl-default",
    );
    expect(requestsOf(fetchMock)).toEqual([
      {
        method: "PATCH",
        url: "/api/watchlists/wl-default/items/i1",
        body: { status: "WATCHED" },
      },
    ]);
  });

  it("sendet beim bereits gewählten Status nichts und schliesst nur das Menü", () => {
    const fetchMock = mockWatchlistApi(() => ({ status: 500 }));
    renderDetail();

    fireEvent.click(within(openMenu("Dune")).getByRole("menuitemradio", { name: "Gesehen" }));

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("verschiebt einen Eintrag in eine andere Liste", async () => {
    const fetchMock = mockWatchlistApi(() => ({
      body: { item: { ...items[1], watchlistId: "wl-2" } },
    }));
    renderDetail();

    fireEvent.click(
      within(openMenu("Game of Thrones")).getByRole("menuitem", { name: "Wochenende" }),
    );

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

    fireEvent.click(within(openMenu("Dune")).getByRole("menuitem", { name: "Wochenende" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Dieser Titel ist bereits in der gewählten Liste.",
    );
    expect(entryNames()).toContain("Dune");
  });

  it("entfernt einen Eintrag per DELETE", async () => {
    const fetchMock = mockWatchlistApi(() => ({ status: 204 }));
    renderDetail();

    fireEvent.click(within(openMenu("The Matrix")).getByRole("menuitem", { name: "Entfernen" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "«The Matrix» aus der Liste entfernt.",
    );
    expect(entryNames()).toEqual(["Game of Thrones", "Dune"]);
    expect(requestsOf(fetchMock)).toEqual([
      { method: "DELETE", url: "/api/watchlists/wl-default/items/i1", body: undefined },
    ]);
  });

  it("zeigt bei leerer Liste einen Hinweis mit Link zur Suche", () => {
    render(<WatchlistDetail watchlist={otherList} items={[]} lists={[otherList]} filter="all" />);
    expect(screen.getByText(/Diese Liste ist noch leer/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Titel suchen" })).toHaveAttribute("href", "/search");
    expect(screen.queryByRole("list", { name: "Einträge" })).not.toBeInTheDocument();
  });

  it("zeigt bei Serien mit bekannten Episodenzahlen einen Fortschrittsbalken", () => {
    const series = {
      ...itemFixture("i9", "WATCHING", { name: "Dark", type: "tv", tmdbId: 70523 }),
      progress: { watchedEpisodes: 5, totalEpisodes: 26 },
    };
    const movie = {
      ...itemFixture("i8", "PLANNED", { name: "Heat", tmdbId: 949 }),
      progress: { watchedEpisodes: 1, totalEpisodes: 1 },
    };
    render(
      <WatchlistDetail
        watchlist={defaultList}
        items={[series, movie]}
        lists={[defaultList]}
        filter="all"
      />,
    );

    const bars = screen.getAllByRole("progressbar");
    expect(bars).toHaveLength(1);
    expect(bars[0]).toHaveAccessibleName("Episodenfortschritt von Dark");
    expect(bars[0]).toHaveAttribute("aria-valuenow", "5");
    expect(screen.getByText("5 / 26 Episoden")).toBeInTheDocument();
  });
});
