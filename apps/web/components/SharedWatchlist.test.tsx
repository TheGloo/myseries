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
    expect(screen.getByText(/Watchlist von @bruno/)).toHaveTextContent("2 Einträge");
    expect(screen.getByRole("link", { name: "Zurück zum Profil von @bruno" })).toHaveAttribute(
      "href",
      "/u/bruno",
    );

    const rows = within(screen.getByRole("list", { name: "Einträge" })).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByRole("link", { name: "Dark" })).toHaveAttribute(
      "href",
      "/titles/tv-1",
    );
    expect(within(rows[0]!).getByRole("img", { name: "Poster von Dark" })).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent("Läuft");
    expect(
      within(rows[1]!).getByRole("img", { name: "Kein Poster für Fargo" }),
    ).toBeInTheDocument();
    expect(rows[1]).toHaveTextContent("Geplant");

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

    expect(await screen.findByRole("link", { name: "Sherlock" })).toBeInTheDocument();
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
    expect(screen.queryByRole("list", { name: "Einträge" })).not.toBeInTheDocument();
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
