import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  return posterRows().map((row) => {
    const href = within(row).getByRole("link").getAttribute("href");
    return items.find((item) => `/titles/${item.title.id}` === href)?.title.name ?? "";
  });
}

const GROUP_LIST = /^(Geplant|Läuft|Gesehen)$/;

/** Poster aller sichtbaren Statusgruppen, in Anzeigereihenfolge. */
function posterRows(): HTMLElement[] {
  return screen
    .queryAllByRole("list", { name: GROUP_LIST })
    .flatMap((list) => within(list).getAllByRole("listitem"));
}

describe("WatchlistDetail", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lässt nur Gesehenes bewerten und speichert die Punkte", async () => {
    const fetchMock = mockWatchlistApi(() => ({
      body: { rating: { score: 8, ratedAt: "2026-12-10T10:00:00.000Z" } },
    }));
    renderDetail();

    expect(screen.getAllByRole("combobox", { name: /^Bewertung für/ })).toHaveLength(1);
    const select = screen.getByRole("combobox", { name: "Bewertung für Dune" });
    fireEvent.change(select, { target: { value: "8" } });

    await waitFor(() => expect(select).not.toBeDisabled());
    expect(select).toHaveValue("8");
    expect(requestsOf(fetchMock)).toEqual([
      { method: "PUT", url: "/api/titles/movie-438631/rating", body: { score: 8 } },
    ]);
  });

  it("öffnet und schliesst «Per Sprache eintragen»", () => {
    renderDetail();
    fireEvent.click(screen.getByRole("button", { name: "Per Sprache eintragen" }));
    const panel = screen.getByRole("region", { name: "Per Sprache eintragen" });
    expect(within(panel).getByLabelText("Erkannter Text")).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "Schliessen" }));
    expect(screen.queryByRole("region", { name: "Per Sprache eintragen" })).toBeNull();
  });

  it("zeigt alle Einträge im Poster-Raster mit Poster, Name, Jahr, Status und Titel-Link", () => {
    renderDetail();

    expect(screen.getByText("3 Einträge")).toBeInTheDocument();
    // Gruppiert: «Läuft» vor «Geplant» vor «Gesehen».
    expect(entryNames()).toEqual(["Game of Thrones", "The Matrix", "Dune"]);
    const rows = posterRows();
    const matrix = within(rows[1]!).getByRole("link");
    expect(matrix).toHaveAttribute("href", "/titles/movie-603");
    expect(matrix).toHaveTextContent("The Matrix");
    expect(matrix).toHaveTextContent("1999");
    expect(within(matrix).getByRole("img", { name: "The Matrix" })).toBeInTheDocument();
    expect(within(matrix).getByText("Geplant")).toBeInTheDocument();

    const got = within(rows[0]!).getByRole("link");
    expect(got).toHaveAttribute("href", "/titles/tv-1399");
    expect(within(got).queryByRole("img")).not.toBeInTheDocument();
    expect(within(got).getByTestId("poster-placeholder")).toHaveTextContent("GO");
    expect(within(got).getByText("Läuft")).toBeInTheDocument();
    expect(within(rows[2]!).getByRole("link")).toHaveTextContent("Gesehen");
  });

  it("gruppiert die Einträge nach Status mit Überschriften, die auf den Filter verlinken", () => {
    renderDetail();

    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      "Läuft1›",
      "Geplant1›",
      "Gesehen1›",
    ]);
    expect(
      headings.map((heading) => within(heading).getByRole("link").getAttribute("href")),
    ).toEqual([
      "/watchlists/wl-default?status=watching",
      "/watchlists/wl-default?status=planned",
      "/watchlists/wl-default?status=watched",
    ]);
    const watching = screen.getByRole("region", { name: /Läuft/ });
    expect(within(watching).getByRole("link", { name: /Game of Thrones/ })).toBeInTheDocument();
    expect(within(watching).queryByRole("link", { name: /Dune/ })).not.toBeInTheDocument();
  });

  it("lässt leere Gruppen weg", () => {
    render(
      <WatchlistDetail
        watchlist={defaultList}
        items={[items[0]!, items[2]!]}
        lists={[defaultList]}
        filter="all"
      />,
    );

    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Geplant1›",
      "Gesehen1›",
    ]);
  });

  it("zeigt mit Filter nur die Gruppe; ihre Überschrift führt zurück zu allen", () => {
    renderDetail("WATCHING");

    const heading = screen.getByRole("heading", { level: 2 });
    expect(heading).toHaveTextContent("Läuft");
    expect(within(heading).getByRole("link")).toHaveAttribute("href", "/watchlists/wl-default");
    expect(within(heading).getByRole("link")).toHaveTextContent("Alle anzeigen");
  });

  it("verschiebt einen Eintrag nach Statuswechsel in die neue Gruppe", async () => {
    mockWatchlistApi(() => ({ body: { item: { ...items[0], status: "WATCHED" } } }));
    renderDetail();

    fireEvent.click(within(openMenu("The Matrix")).getByRole("menuitemradio", { name: "Gesehen" }));

    await screen.findByRole("status");
    const watched = screen.getByRole("region", { name: /Gesehen/ });
    expect(within(watched).getByRole("link", { name: /The Matrix/ })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Geplant/ })).not.toBeInTheDocument();
  });

  it("verlinkt die Filter-Chips über ?status= mit Anzahl und markiert den aktiven", () => {
    renderDetail("WATCHED");

    const filter = screen.getByRole("navigation", { name: "Statusfilter" });
    const links = within(filter).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Alle3", "/watchlists/wl-default"],
      ["Läuft1", "/watchlists/wl-default?status=watching"],
      ["Geplant1", "/watchlists/wl-default?status=planned"],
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

    const rows = posterRows();
    const button = within(rows[1]!).getByRole("button", { name: "Aktionen für The Matrix" });
    expect(within(rows[1]!).getByRole("link")).not.toContainElement(button);
    expect(button).toHaveAttribute("aria-haspopup", "menu");
    expect(button).toHaveAttribute("aria-expanded", "false");
    // Unter dem Poster nur die Bewertung (bei Gesehenem); Status & Co. erscheinen erst im Menü.
    expect(screen.getAllByRole("combobox").map((el) => el.getAttribute("aria-label"))).toEqual([
      "Bewertung für Dune",
    ]);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    const menu = openMenu("The Matrix");
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(
      within(menu)
        .getAllByRole("menuitemradio")
        .map((option) => [option.textContent, option.getAttribute("aria-checked")]),
    ).toEqual([
      ["Läuft", "false"],
      ["Geplant", "true"],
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
    expect(screen.getByRole("link", { name: "Titel suchen" })).toHaveAttribute("href", "/");
    expect(posterRows()).toHaveLength(0);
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
