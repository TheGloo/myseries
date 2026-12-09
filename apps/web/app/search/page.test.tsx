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

    expect(screen.getByRole("searchbox", { name: "Film oder Serie suchen" })).toBeInTheDocument();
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
    expect(movie.getByText("(1999)")).toBeInTheDocument();
    expect(movie.getByText("Film")).toBeInTheDocument();
    const poster = movie.getByRole("img", { name: "Poster von The Matrix" });
    expect(decodeURIComponent(poster.getAttribute("src") ?? "")).toContain(
      "https://image.tmdb.org/t/p/w185/matrix.jpg",
    );

    const series = within(items[1]!);
    expect(series.getByRole("link")).toHaveAttribute("href", "/titles/tv-1399");
    expect(series.getByText("Serie")).toBeInTheDocument();
    expect(series.getByText("(2011)")).toBeInTheDocument();
    expect(
      series.getByRole("img", { name: "Kein Poster für Game of Thrones" }),
    ).toBeInTheDocument();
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
  });

  it("zeigt einen Hinweis, wenn es keine Treffer gibt", async () => {
    mockApi(() => ({ body: { page: 1, totalPages: 0, results: [] } }));

    await renderSearch({ q: "xyz" });

    expect(screen.getByText("Keine Treffer für «xyz».")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Seiten" })).not.toBeInTheDocument();
  });

  it("zeigt einen Fehlerzustand, wenn die API einen Fehler liefert", async () => {
    mockApi(() => ({ status: 502, body: { message: "TMDB ist nicht erreichbar" } }));

    await renderSearch({ q: "matrix" });

    expect(screen.getByRole("alert")).toHaveTextContent("Die Suche ist gerade nicht verfügbar");
  });

  it("zeigt einen Fehlerzustand, wenn die API nicht erreichbar ist", async () => {
    mockApi(() => new TypeError("fetch failed"));

    await renderSearch({ q: "matrix" });

    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
