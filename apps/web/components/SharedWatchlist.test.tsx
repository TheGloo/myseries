import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { WatchlistItem } from "@/lib/watchlists";

import { SharedWatchlist } from "./SharedWatchlist";

type Route = { status?: number; body?: unknown };

/** Mockt `fetch` für relative `/api/...`-Pfade; unbekannte Pfade liefern 404. */
function mockRoutes(routes: Record<string, Route>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const route = routes[String(input)] ?? { status: 404, body: { error: { code: "NOT_FOUND" } } };
    return new Response(JSON.stringify(route.body ?? null), {
      status: route.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function item(id: string, name: string, status: WatchlistItem["status"]): WatchlistItem {
  return {
    id,
    watchlistId: "w1",
    titleId: `t-${id}`,
    status,
    addedAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    title: {
      id: `t-${id}`,
      type: "tv",
      tmdbId: Number(id.replace(/\D/g, "")) || 1,
      name,
      posterPath: id === "i1" ? "/poster.jpg" : null,
      releaseDate: "2019-04-01",
    },
  };
}

const watchlist = {
  id: "w1",
  name: "Krimis",
  isDefault: false,
  itemCount: 2,
  createdAt: "2026-10-01T10:00:00.000Z",
  updatedAt: "2026-10-01T10:00:00.000Z",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const GROUP_LIST = /^(Geplant|Läuft|Gesehen)$/;

/** Poster aller sichtbaren Statusgruppen, in Anzeigereihenfolge. */
function posterRows(): HTMLElement[] {
  return screen
    .queryAllByRole("list", { name: GROUP_LIST })
    .flatMap((list) => within(list).getAllByRole("listitem"));
}

describe("SharedWatchlist", () => {
  it("zeigt die Einträge mit Poster, Titel-Link und Status ohne Bearbeitungsaktionen", async () => {
    mockRoutes({
      "/api/users/bruno/watchlists/w1": {
        body: {
          watchlist,
          items: [item("i1", "Dark", "WATCHING"), item("i2", "Fargo", "PLANNED")],
        },
      },
    });

    const { container } = render(<SharedWatchlist username="bruno" id="w1" filter="all" />);

    expect(await screen.findByRole("heading", { level: 1, name: "Krimis" })).toBeInTheDocument();
    expect(container.querySelector("button, select, form, input")).toBeNull();
    expect(screen.getByText("Nur lesen")).toBeInTheDocument();
    const owner = screen.getByText(/Watchlist von/);
    expect(owner).toHaveTextContent("Watchlist von @bruno · 2 Einträge");
    expect(within(owner).getByRole("link", { name: "@bruno" })).toHaveAttribute("href", "/u/bruno");
    expect(screen.getByRole("link", { name: "Zurück zum Profil von @bruno" })).toHaveAttribute(
      "href",
      "/u/bruno",
    );

    const rows = posterRows();
    expect(rows).toHaveLength(2);
    // Gruppiert: «Läuft» vor «Geplant».
    const dark = within(rows[0]!).getByRole("link");
    expect(dark).toHaveAttribute("href", "/titles/tv-1");
    expect(dark).toHaveTextContent("Dark");
    expect(within(dark).getByRole("img", { name: "Dark" })).toBeInTheDocument();
    expect(within(dark).getByText("Läuft")).toBeInTheDocument();
    const fargo = within(rows[1]!).getByRole("link");
    expect(within(fargo).queryByRole("img")).not.toBeInTheDocument();
    expect(within(fargo).getByTestId("poster-placeholder")).toBeInTheDocument();
    expect(within(fargo).getByText("Geplant")).toBeInTheDocument();

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("lädt mit Statusfilter gefiltert und markiert den aktiven Filter", async () => {
    const fetchMock = mockRoutes({
      "/api/users/bruno/watchlists/w1?status=WATCHED": {
        body: { watchlist, items: [item("i3", "Sherlock", "WATCHED")] },
      },
    });

    render(<SharedWatchlist username="bruno" id="w1" filter="WATCHED" />);

    expect(await screen.findByRole("link", { name: /Sherlock/ })).toBeInTheDocument();
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual([
      "/api/users/bruno/watchlists/w1?status=WATCHED",
    ]);

    const nav = screen.getByRole("navigation", { name: "Statusfilter" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Alle", "/u/bruno/watchlists/w1"],
      ["Geplant", "/u/bruno/watchlists/w1?status=planned"],
      ["Läuft", "/u/bruno/watchlists/w1?status=watching"],
      ["Gesehen", "/u/bruno/watchlists/w1?status=watched"],
    ]);
    expect(within(nav).getByRole("link", { name: "Gesehen" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: "Alle" })).not.toHaveAttribute("aria-current");
  });

  it("meldet leere Filterergebnisse", async () => {
    mockRoutes({
      "/api/users/bruno/watchlists/w1?status=PLANNED": { body: { watchlist, items: [] } },
    });

    render(<SharedWatchlist username="bruno" id="w1" filter="PLANNED" />);

    expect(await screen.findByText("Keine Einträge mit diesem Status.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Filter zurücksetzen" })).toHaveAttribute(
      "href",
      "/u/bruno/watchlists/w1",
    );
  });

  it("zeigt bei leerer Liste nur einen Hinweis ohne Suchaufforderung", async () => {
    mockRoutes({
      "/api/users/bruno/watchlists/w1": {
        body: { watchlist: { ...watchlist, itemCount: 0 }, items: [] },
      },
    });

    render(<SharedWatchlist username="bruno" id="w1" filter="all" />);

    expect(await screen.findByText("Diese Liste ist leer.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /suchen/i })).not.toBeInTheDocument();
    expect(posterRows()).toHaveLength(0);
  });

  it("zeigt bei 404 dieselbe Ansicht wie die Profilseite", async () => {
    mockRoutes({});

    render(<SharedWatchlist username="geheim" id="w9" filter="all" />);

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Profil nicht gefunden oder nicht freigegeben",
      }),
    ).toBeInTheDocument();
    expect(posterRows()).toHaveLength(0);
  });

  it("zeigt bei 403 dieselbe Ansicht wie bei 404", async () => {
    mockRoutes({
      "/api/users/bruno/watchlists/w2": { status: 403, body: { error: { code: "FORBIDDEN" } } },
    });

    render(<SharedWatchlist username="bruno" id="w2" filter="all" />);

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Profil nicht gefunden oder nicht freigegeben",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("meldet einen Fehler, wenn die API nicht erreichbar ist", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Netzwerkfehler");
      }),
    );

    render(<SharedWatchlist username="bruno" id="w1" filter="all" />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Die Liste konnte gerade nicht geladen werden.",
    );
  });
});
