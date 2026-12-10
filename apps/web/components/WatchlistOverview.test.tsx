import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Watchlist } from "@/lib/watchlists";
import {
  defaultList,
  mockWatchlistApi,
  otherList,
  requestsOf,
  watchlistFixture,
} from "@/test/watchlist-mock";

import { WatchlistOverview } from "./WatchlistOverview";

describe("WatchlistOverview", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rendert die Listen mit Name, Anzahl und Standard-Kennzeichnung", () => {
    render(<WatchlistOverview initial={[defaultList, otherList]} />);

    const rows = within(screen.getByRole("list", { name: "Deine Listen" })).getAllByRole(
      "listitem",
    );
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByRole("link", { name: "Meine Watchlist" })).toHaveAttribute(
      "href",
      "/watchlists/wl-default",
    );
    expect(rows[0]).toHaveTextContent("Standard");
    expect(rows[0]).toHaveTextContent("3 Einträge");
    expect(rows[1]).toHaveTextContent("1 Eintrag");
    expect(rows[1]).not.toHaveTextContent("Standard");
    // Die Standardliste lässt sich nicht löschen.
    expect(
      screen.queryByRole("button", { name: "«Meine Watchlist» löschen" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "«Wochenende» löschen" })).toBeInTheDocument();
  });

  function previewOf(list: Watchlist) {
    render(<WatchlistOverview initial={[list]} />);
    const preview = screen.getByTestId("poster-preview");
    return {
      preview,
      images: Array.from(preview.querySelectorAll("img")),
      filled: preview.querySelectorAll('[data-slot="filled"]').length,
      empty: preview.querySelectorAll('[data-slot="empty"]').length,
    };
  }

  it("zeigt je Karte eine dekorative Postervorschau mit 4 Plätzen", () => {
    render(<WatchlistOverview initial={[defaultList, otherList]} />);

    const previews = screen.getAllByTestId("poster-preview");
    expect(previews).toHaveLength(2);
    expect(previews[0]).toHaveAttribute("aria-hidden", "true");
    expect(previews[0]!.children).toHaveLength(4);
    expect(previews[1]!.children).toHaveLength(4);
  });

  it("3 Einträge mit Poster: 3 Bilder (w185, alt leer) und 1 leerer Platz", () => {
    const { images, filled, empty } = previewOf(defaultList);

    expect(images).toHaveLength(3);
    for (const image of images) {
      expect(image).toHaveAttribute("alt", "");
    }
    const src = decodeURIComponent(images[0]!.getAttribute("src") ?? "");
    expect(src).toContain("https://image.tmdb.org/t/p/w185/poster-a.jpg");
    expect(filled).toBe(0);
    expect(empty).toBe(1);
  });

  it("leere Liste: keine Bilder, 4 leere Plätze", () => {
    const { images, filled, empty } = previewOf(watchlistFixture({ itemCount: 0 }));

    expect(images).toHaveLength(0);
    expect(filled).toBe(0);
    expect(empty).toBe(4);
  });

  it("Eintrag ohne Poster erscheint als gefüllter Platzhalter, nicht als Bild", () => {
    const { images, filled, empty } = previewOf(
      watchlistFixture({ itemCount: 2, previewPosters: ["/nur-eins.jpg"] }),
    );

    expect(images).toHaveLength(1);
    expect(filled).toBe(1);
    expect(empty).toBe(2);
  });

  it("toleriert fehlendes previewPosters (Platzhalter nach itemCount)", () => {
    const legacy = watchlistFixture({ itemCount: 5 }) as Partial<Watchlist>;
    delete legacy.previewPosters;
    const { images, filled, empty } = previewOf(legacy as Watchlist);

    expect(images).toHaveLength(0);
    expect(filled).toBe(4);
    expect(empty).toBe(0);
  });

  it("zeigt ohne Listen einen leeren Zustand mit Link zur Suche", () => {
    render(<WatchlistOverview initial={[]} />);

    expect(screen.getByText("Du hast noch keine Listen.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Titel suchen" })).toHaveAttribute("href", "/search");
    expect(screen.queryByRole("list", { name: "Deine Listen" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Liste anlegen" })).toBeInTheDocument();
  });

  it("legt eine Liste per POST /api/watchlists an", async () => {
    const created = watchlistFixture({ id: "wl-3", name: "Krimis", isDefault: false });
    const fetchMock = mockWatchlistApi(() => ({ status: 201, body: { watchlist: created } }));
    render(<WatchlistOverview initial={[defaultList]} />);

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "  Krimis " } });
    fireEvent.click(screen.getByRole("button", { name: "Liste anlegen" }));

    expect(await screen.findByRole("link", { name: "Krimis" })).toHaveAttribute(
      "href",
      "/watchlists/wl-3",
    );
    expect(requestsOf(fetchMock)).toEqual([
      { method: "POST", url: "/api/watchlists", body: { name: "Krimis" } },
    ]);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
  });

  it("prüft leere Namen ohne API-Aufruf", () => {
    const fetchMock = mockWatchlistApi(() => ({ status: 201 }));
    render(<WatchlistOverview initial={[defaultList]} />);

    fireEvent.click(screen.getByRole("button", { name: "Liste anlegen" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Bitte gib einen Namen ein.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("zeigt 409 (Name vergeben) verständlich an", async () => {
    mockWatchlistApi(() => ({
      status: 409,
      body: { error: { code: "WATCHLIST_NAME_TAKEN", message: "x" } },
    }));
    render(<WatchlistOverview initial={[defaultList]} />);

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Meine Watchlist" } });
    fireEvent.click(screen.getByRole("button", { name: "Liste anlegen" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Du hast bereits eine Liste mit diesem Namen.",
    );
  });

  it("benennt eine Liste per PATCH /api/watchlists/:id um", async () => {
    const renamed = { ...otherList, name: "Sonntag" };
    const fetchMock = mockWatchlistApi(() => ({ body: { watchlist: renamed } }));
    render(<WatchlistOverview initial={[defaultList, otherList]} />);

    fireEvent.click(screen.getByRole("button", { name: "«Wochenende» umbenennen" }));
    fireEvent.change(screen.getByLabelText("Neuer Name für «Wochenende»"), {
      target: { value: "Sonntag" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));

    expect(await screen.findByRole("link", { name: "Sonntag" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Wochenende" })).not.toBeInTheDocument();
    // Die Vorschau der umbenannten Liste zeigt weiterhin ihr Poster.
    expect(screen.getAllByTestId("poster-preview")[1]!.querySelectorAll("img")).toHaveLength(1);
    expect(requestsOf(fetchMock)).toEqual([
      { method: "PATCH", url: "/api/watchlists/wl-2", body: { name: "Sonntag" } },
    ]);
  });

  it("löscht eine Liste erst nach Bestätigung per DELETE /api/watchlists/:id", async () => {
    const fetchMock = mockWatchlistApi(() => ({ status: 204 }));
    render(<WatchlistOverview initial={[defaultList, otherList]} />);

    fireEvent.click(screen.getByRole("button", { name: "«Wochenende» löschen" }));
    expect(fetchMock).not.toHaveBeenCalled();
    const confirm = screen.getByRole("group", { name: "Löschen von «Wochenende» bestätigen" });
    expect(confirm).toHaveTextContent("Wirklich löschen?");

    fireEvent.click(within(confirm).getByRole("button", { name: "Ja, löschen" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Liste «Wochenende» gelöscht.");
    expect(screen.queryByRole("link", { name: "Wochenende" })).not.toBeInTheDocument();
    expect(requestsOf(fetchMock)).toEqual([
      { method: "DELETE", url: "/api/watchlists/wl-2", body: undefined },
    ]);
    // DELETE braucht Content-Type application/json (CSRF-Schutz der API).
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
  });

  it("bricht das Löschen ohne API-Aufruf ab", () => {
    const fetchMock = mockWatchlistApi(() => ({ status: 204 }));
    render(<WatchlistOverview initial={[defaultList, otherList]} />);

    fireEvent.click(screen.getByRole("button", { name: "«Wochenende» löschen" }));
    fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));

    expect(screen.getByRole("link", { name: "Wochenende" })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
