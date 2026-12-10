import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockApi, searchPageFixture } from "@/test/api-mock";

import SearchRoute from "./page";

async function renderSearch(params: Record<string, string>) {
  render(await SearchRoute({ searchParams: Promise.resolve(params) }));
}

describe("Suchseite", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt ohne Suchbegriff nur das Formular und ruft die API nicht auf", async () => {
    const fetchMock = mockApi(() => ({ body: searchPageFixture }));

    await renderSearch({});

    expect(screen.getByRole("combobox", { name: "Film oder Serie suchen" })).toBeInTheDocument();
    expect(screen.getByText("Gib einen Film- oder Serientitel ein.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("zeigt die Ergebnisliste mit Poster, Name, Jahr, Typ-Badge und Link", async () => {
    const fetchMock = mockApi(() => ({ body: searchPageFixture }));

    await renderSearch({ q: " matrix " });

    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.origin).toBe("http://localhost:3001");
    expect(url.pathname).toBe("/titles/search");
    expect(url.searchParams.get("q")).toBe("matrix");
    expect(url.searchParams.get("page")).toBe("1");

    const items = within(screen.getByRole("list", { name: "Suchergebnisse" })).getAllByRole(
      "listitem",
    );
    expect(items).toHaveLength(2);

    const movie = within(items[0]!);
    expect(movie.getByRole("link")).toHaveAttribute("href", "/titles/movie-603");
    expect(movie.getByText("The Matrix")).toBeInTheDocument();
    expect(movie.getByText("1999")).toBeInTheDocument();
    const poster = movie.getByRole("img", { name: "The Matrix" });
    expect(decodeURIComponent(poster.getAttribute("src") ?? "")).toContain(
      "https://image.tmdb.org/t/p/w342/matrix.jpg",
    );

    const series = within(items[1]!);
    expect(series.getByRole("link")).toHaveAttribute("href", "/titles/tv-1399");
    expect(series.getByText("Game of Thrones")).toBeInTheDocument();
    expect(series.getByText("2011")).toBeInTheDocument();
    expect(series.queryByRole("img")).not.toBeInTheDocument();
    expect(series.getByTestId("poster-placeholder")).toHaveTextContent("GO");
  });

  it("zeigt je Ergebnis ein Typ-Badge im Basis-Badge-Stil", async () => {
    mockApi(() => ({ body: searchPageFixture }));

    await renderSearch({ q: "matrix" });

    const [movieItem, seriesItem] = within(
      screen.getByRole("list", { name: "Suchergebnisse" }),
    ).getAllByRole("listitem");
    const movieBadge = within(movieItem!).getByText("Film");
    expect(movieBadge).toHaveClass("badge", "badge-accent");
    const seriesBadge = within(seriesItem!).getByText("Serie");
    expect(seriesBadge).toHaveClass("badge", "badge-primary");
    expect(within(movieItem!).queryByText("Serie")).not.toBeInTheDocument();
    expect(within(seriesItem!).queryByText("Film")).not.toBeInTheDocument();
  });

  it("zeigt eine Pagination mit Links auf die Nachbarseiten", async () => {
    mockApi(() => ({ body: { ...searchPageFixture, page: 2 } }));

    await renderSearch({ q: "matrix", page: "2" });

    const nav = within(screen.getByRole("navigation", { name: "Seiten" }));
    expect(nav.getByText("Seite 2 von 3")).toBeInTheDocument();
    expect(nav.getByRole("link", { name: "Zurück" })).toHaveAttribute("href", "/search?q=matrix");
    expect(nav.getByRole("link", { name: "Weiter" })).toHaveAttribute(
      "href",
      "/search?q=matrix&page=3",
    );

    const current = nav.getByRole("link", { name: "Seite 2" });
    expect(current).toHaveAttribute("aria-current", "page");
    expect(current).toHaveAttribute("href", "/search?q=matrix&page=2");
    expect(nav.getByRole("link", { name: "Seite 1" })).not.toHaveAttribute("aria-current");
    expect(nav.getByRole("link", { name: "Seite 3" })).toHaveAttribute(
      "href",
      "/search?q=matrix&page=3",
    );
  });

  it("zeigt auf der ersten Seite keinen Zurück-Link", async () => {
    mockApi(() => ({ body: searchPageFixture }));

    await renderSearch({ q: "matrix" });

    const nav = within(screen.getByRole("navigation", { name: "Seiten" }));
    expect(nav.queryByRole("link", { name: "Zurück" })).not.toBeInTheDocument();
    expect(nav.getByRole("link", { name: "Seite 1" })).toHaveAttribute("aria-current", "page");
    expect(nav.getByRole("link", { name: "Weiter" })).toHaveAttribute(
      "href",
      "/search?q=matrix&page=2",
    );
  });

  it("zeigt einen gestalteten Leerzustand, wenn es keine Treffer gibt", async () => {
    mockApi(() => ({ body: { page: 1, totalPages: 0, results: [] } }));

    await renderSearch({ q: "xyz" });

    const message = screen.getByText("Keine Treffer für «xyz».");
    expect(message.closest(".card")).not.toBeNull();
    expect(screen.queryByRole("list", { name: "Suchergebnisse" })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Seiten" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("zeigt einen Fehlerzustand, wenn die API einen Fehler liefert", async () => {
    mockApi(() => ({ status: 502, body: { message: "TMDB ist nicht erreichbar" } }));

    await renderSearch({ q: "matrix" });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Die Suche ist gerade nicht verfügbar");
    expect(alert).toHaveClass("card");
  });

  it("zeigt einen Fehlerzustand, wenn die API nicht erreichbar ist", async () => {
    mockApi(() => new TypeError("fetch failed"));

    await renderSearch({ q: "matrix" });

    expect(screen.getByRole("alert")).toHaveTextContent("Die Suche ist gerade nicht verfügbar");
  });

  it("zeigt bei 500 weiterhin die allgemeine Fehlermeldung", async () => {
    mockApi(() => ({
      status: 500,
      body: { error: { code: "INTERNAL_ERROR", message: "Interner Fehler" } },
    }));

    await renderSearch({ q: "matrix" });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Die Suche ist gerade nicht verfügbar");
    expect(alert).not.toHaveTextContent("Zu viele Suchanfragen");
  });

  it("zeigt bei 429 eine eigene Rate-Limit-Meldung mit Wartezeit aus Retry-After", async () => {
    mockApi(() => ({
      status: 429,
      body: { error: { code: "RATE_LIMITED", message: "Zu viele Anfragen." } },
      headers: { "retry-after": "42" },
    }));

    await renderSearch({ q: "matrix" });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Zu viele Suchanfragen.");
    expect(alert).toHaveTextContent("Bitte versuche es in etwa 42 Sekunden erneut.");
    expect(alert).not.toHaveTextContent("nicht verfügbar");
    expect(alert).toHaveClass("card");
    expect(screen.queryByText(/Keine Treffer/)).not.toBeInTheDocument();
  });

  it("zeigt bei 429 ohne Retry-After eine feste Formulierung", async () => {
    mockApi(() => ({ status: 429, body: { error: { code: "RATE_LIMITED", message: "x" } } }));

    await renderSearch({ q: "matrix" });

    const alert = within(screen.getByRole("alert"));
    expect(alert.getByText("Zu viele Suchanfragen.")).toBeInTheDocument();
    expect(alert.getByText("Bitte warte einen Moment und versuche es erneut.")).toBeInTheDocument();
  });
});
