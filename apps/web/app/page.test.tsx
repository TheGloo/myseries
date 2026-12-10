import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Api from "@/lib/api";
import { mockApi, searchPageFixture } from "@/test/api-mock";
import { userFixture } from "@/test/auth-mock";

import HomePage, { generateMetadata } from "./page";

const getCurrentUser = vi.fn();

vi.mock("@/lib/session", () => ({ getCurrentUser: () => getCurrentUser() }));

const getUpNext = vi.fn();

vi.mock("@/lib/up-next-server", () => ({ getUpNext: () => getUpNext() }));

const getTrending = vi.fn();

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof Api>()),
  getTrending: () => getTrending(),
}));

const trendingItems = [
  {
    id: "tv-1399",
    type: "tv" as const,
    tmdbId: 1399,
    name: "Game of Thrones",
    posterPath: "/got.jpg",
    releaseDate: "2011-04-17",
    overview: null,
  },
  {
    id: "movie-603",
    type: "movie" as const,
    tmdbId: 603,
    name: "Matrix",
    posterPath: null,
    releaseDate: "1999-03-30",
    overview: null,
  },
];

const upNextItem = {
  title: { id: "tv-1399", name: "Game of Thrones", posterPath: null, backdropPath: null },
  nextEpisode: {
    id: "ep-1",
    seasonNumber: 1,
    episodeNumber: 2,
    name: "Der Königsweg",
    airDate: "2011-04-24T00:00:00.000Z",
    runtime: 56,
  },
  upcomingEpisode: null,
  watchedCount: 1,
  airedCount: 73,
  lastActivityAt: "2026-12-01T10:00:00.000Z",
};

async function renderHome(params: Record<string, string> = {}) {
  render(await HomePage({ searchParams: Promise.resolve(params) }));
}

describe("HomePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentUser.mockResolvedValue(null);
    getUpNext.mockResolvedValue(null);
    getTrending.mockResolvedValue([]);
  });

  it("zeigt den Titel MySeries", async () => {
    await renderHome();

    expect(screen.getByRole("heading", { level: 1, name: "MySeries" })).toBeInTheDocument();
  });

  it("zeigt eine kurze Beschreibung", async () => {
    await renderHome();

    expect(screen.getByText(/Watchlists für Filme und Serien/)).toBeInTheDocument();
  });

  it("zeigt im Hero ein Suchfeld, das auf die Startseite abschickt", async () => {
    await renderHome();

    const form = screen.getByRole("search");
    expect(form).toHaveAttribute("action", "/");
    expect(form).toHaveAttribute("method", "get");
    expect(within(form).getByRole("combobox", { name: "Film oder Serie suchen" })).toHaveAttribute(
      "name",
      "q",
    );
    expect(within(form).getByRole("button", { name: "Suchen" })).toBeInTheDocument();
  });

  it("zeigt ohne Login keine Links zu Watchlists und Freunden", async () => {
    await renderHome();

    expect(screen.queryByRole("navigation", { name: "Schnellzugriff" })).not.toBeInTheDocument();
  });

  it("zeigt eingeloggt «Weiterschauen» über dem Schnellzugriff", async () => {
    getCurrentUser.mockResolvedValue(userFixture);
    getUpNext.mockResolvedValue([upNextItem]);
    await renderHome();

    const section = screen.getByRole("region", { name: "Weiterschauen" });
    expect(within(section).getByRole("link", { name: "Game of Thrones" })).toHaveAttribute(
      "href",
      "/titles/tv-1399",
    );
    expect(within(section).getByText("Der Königsweg")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Schnellzugriff" });
    expect(section.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([[[]], [null], [undefined]])(
    "blendet «Weiterschauen» ohne Serien oder bei Fehlern aus (%j)",
    async (result) => {
      getCurrentUser.mockResolvedValue(userFixture);
      getUpNext.mockResolvedValue(result);
      await renderHome();

      expect(screen.queryByRole("region", { name: "Weiterschauen" })).not.toBeInTheDocument();
      expect(screen.getByRole("navigation", { name: "Schnellzugriff" })).toBeInTheDocument();
    },
  );

  it("zeigt Gästen kein «Weiterschauen»", async () => {
    getUpNext.mockResolvedValue([upNextItem]);
    await renderHome();

    expect(screen.queryByRole("region", { name: "Weiterschauen" })).not.toBeInTheDocument();
  });

  it("verlinkt eingeloggte Nutzer auf Watchlists und Freunde", async () => {
    getCurrentUser.mockResolvedValue(userFixture);
    await renderHome();

    const nav = within(screen.getByRole("navigation", { name: "Schnellzugriff" }));
    expect(nav.getByRole("link", { name: /Meine Watchlists/ })).toHaveAttribute(
      "href",
      "/watchlists",
    );
    expect(nav.getByRole("link", { name: /^Freunde/ })).toHaveAttribute("href", "/freunde");
    expect(nav.getByRole("link", { name: /^Demnächst/ })).toHaveAttribute("href", "/demnaechst");
  });
});

describe("HomePage «Im Trend»", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentUser.mockResolvedValue(null);
    getUpNext.mockResolvedValue(null);
    getTrending.mockResolvedValue(trendingItems);
  });

  it("zeigt Gästen die angesagten Titel unter den Funktionen", async () => {
    await renderHome();

    const section = screen.getByRole("region", { name: "Im Trend" });
    const list = within(section).getByRole("list", { name: "Angesagte Filme und Serien" });
    const links = within(list).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/titles/tv-1399",
      "/titles/movie-603",
    ]);
    expect(within(links[0]!).getByText("Serie")).toBeInTheDocument();
    expect(within(links[1]!).getByText("1999")).toBeInTheDocument();
    const features = screen.getByRole("list", { name: "Funktionen" });
    expect(
      features.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("zeigt Eingeloggten die angesagten Titel unter dem Schnellzugriff", async () => {
    getCurrentUser.mockResolvedValue(userFixture);

    await renderHome();

    const quick = screen.getByRole("navigation", { name: "Schnellzugriff" });
    const section = screen.getByRole("region", { name: "Im Trend" });
    expect(quick.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ["nicht erreichbar", () => getTrending.mockRejectedValue(new Error("weg"))],
    ["leer", () => getTrending.mockResolvedValue([])],
  ])("lässt den Abschnitt weg, wenn die Trends %s sind", async (_label, arrange) => {
    arrange();

    await renderHome();

    expect(screen.queryByRole("region", { name: "Im Trend" })).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Funktionen" })).toBeInTheDocument();
  });

  it("lädt während der Suche keine Trends", async () => {
    mockApi(() => ({ body: searchPageFixture }));

    await renderHome({ q: "matrix" });

    expect(getTrending).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Im Trend" })).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

describe("HomePage mit Suche", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentUser.mockResolvedValue(null);
    getUpNext.mockResolvedValue(null);
    getTrending.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("ruft ohne Suchbegriff die API nicht auf und zeigt keine Ergebnisse", async () => {
    const fetchMock = mockApi(() => ({ body: searchPageFixture }));

    await renderHome({});

    expect(screen.getByRole("combobox", { name: "Film oder Serie suchen" })).toHaveValue("");
    expect(screen.queryByRole("heading", { name: /Ergebnisse für/ })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("belegt das Suchfeld mit dem Suchbegriff vor und zeigt eine Ergebnis-Überschrift", async () => {
    mockApi(() => ({ body: searchPageFixture }));

    await renderHome({ q: " matrix " });

    expect(screen.getByRole("combobox", { name: "Film oder Serie suchen" })).toHaveValue("matrix");
    expect(
      screen.getByRole("heading", { level: 2, name: "Ergebnisse für «matrix»" }),
    ).toBeInTheDocument();
  });

  it("zeigt den Hero während der Suche kompakt ohne Einleitung", async () => {
    mockApi(() => ({ body: searchPageFixture }));

    await renderHome({ q: "matrix" });

    expect(screen.getByRole("heading", { level: 1, name: "MySeries" })).toBeInTheDocument();
    expect(screen.queryByText(/Watchlists für Filme und Serien/)).not.toBeInTheDocument();
    expect(screen.queryByText("Filme & Serien im Blick")).not.toBeInTheDocument();
  });

  it("setzt den Tab-Titel auf den Suchbegriff", async () => {
    await expect(
      generateMetadata({ searchParams: Promise.resolve({ q: " matrix " }) }),
    ).resolves.toEqual({ title: "matrix – Suche – MySeries" });
    await expect(generateMetadata({ searchParams: Promise.resolve({}) })).resolves.toEqual({});
    await expect(
      generateMetadata({ searchParams: Promise.resolve({ q: "   " }) }),
    ).resolves.toEqual({});
  });

  it("lädt während der Suche kein «Weiterschauen»", async () => {
    getCurrentUser.mockResolvedValue(userFixture);
    mockApi(() => ({ body: searchPageFixture }));

    await renderHome({ q: "matrix" });

    expect(getUpNext).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Weiterschauen" })).not.toBeInTheDocument();
  });

  it("blendet während der Suche den Schnellzugriff aus", async () => {
    getCurrentUser.mockResolvedValue(userFixture);
    mockApi(() => ({ body: searchPageFixture }));

    await renderHome({ q: "matrix" });

    expect(screen.queryByRole("navigation", { name: "Schnellzugriff" })).not.toBeInTheDocument();
  });

  it("zeigt die Ergebnisliste mit Poster, Name, Jahr, Typ-Badge und Link", async () => {
    const fetchMock = mockApi(() => ({ body: searchPageFixture }));

    await renderHome({ q: " matrix " });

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

    await renderHome({ q: "matrix" });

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

    await renderHome({ q: "matrix", page: "2" });

    const nav = within(screen.getByRole("navigation", { name: "Seiten" }));
    expect(nav.getByText("Seite 2 von 3")).toBeInTheDocument();
    expect(nav.getByRole("link", { name: "Zurück" })).toHaveAttribute("href", "/?q=matrix");
    expect(nav.getByRole("link", { name: "Weiter" })).toHaveAttribute("href", "/?q=matrix&page=3");

    const current = nav.getByRole("link", { name: "Seite 2" });
    expect(current).toHaveAttribute("aria-current", "page");
    expect(current).toHaveAttribute("href", "/?q=matrix&page=2");
    expect(nav.getByRole("link", { name: "Seite 1" })).not.toHaveAttribute("aria-current");
    expect(nav.getByRole("link", { name: "Seite 3" })).toHaveAttribute("href", "/?q=matrix&page=3");
  });

  it("zeigt auf der ersten Seite keinen Zurück-Link", async () => {
    mockApi(() => ({ body: searchPageFixture }));

    await renderHome({ q: "matrix" });

    const nav = within(screen.getByRole("navigation", { name: "Seiten" }));
    expect(nav.queryByRole("link", { name: "Zurück" })).not.toBeInTheDocument();
    expect(nav.getByRole("link", { name: "Seite 1" })).toHaveAttribute("aria-current", "page");
    expect(nav.getByRole("link", { name: "Weiter" })).toHaveAttribute("href", "/?q=matrix&page=2");
  });

  it("zeigt einen gestalteten Leerzustand, wenn es keine Treffer gibt", async () => {
    mockApi(() => ({ body: { page: 1, totalPages: 0, results: [] } }));

    await renderHome({ q: "xyz" });

    const message = screen.getByText("Keine Treffer für «xyz».");
    expect(message.closest(".card")).not.toBeNull();
    expect(screen.queryByRole("list", { name: "Suchergebnisse" })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Seiten" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("zeigt einen Fehlerzustand, wenn die API einen Fehler liefert", async () => {
    mockApi(() => ({ status: 502, body: { message: "TMDB ist nicht erreichbar" } }));

    await renderHome({ q: "matrix" });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Die Suche ist gerade nicht verfügbar");
    expect(alert).toHaveClass("card");
  });

  it("zeigt einen Fehlerzustand, wenn die API nicht erreichbar ist", async () => {
    mockApi(() => new TypeError("fetch failed"));

    await renderHome({ q: "matrix" });

    expect(screen.getByRole("alert")).toHaveTextContent("Die Suche ist gerade nicht verfügbar");
  });

  it("zeigt bei 500 weiterhin die allgemeine Fehlermeldung", async () => {
    mockApi(() => ({
      status: 500,
      body: { error: { code: "INTERNAL_ERROR", message: "Interner Fehler" } },
    }));

    await renderHome({ q: "matrix" });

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

    await renderHome({ q: "matrix" });

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Zu viele Suchanfragen.");
    expect(alert).toHaveTextContent("Bitte versuche es in etwa 42 Sekunden erneut.");
    expect(alert).not.toHaveTextContent("nicht verfügbar");
    expect(alert).toHaveClass("card");
    expect(screen.queryByText(/Keine Treffer/)).not.toBeInTheDocument();
  });

  it("zeigt bei 429 ohne Retry-After eine feste Formulierung", async () => {
    mockApi(() => ({ status: 429, body: { error: { code: "RATE_LIMITED", message: "x" } } }));

    await renderHome({ q: "matrix" });

    const alert = within(screen.getByRole("alert"));
    expect(alert.getByText("Zu viele Suchanfragen.")).toBeInTheDocument();
    expect(alert.getByText("Bitte warte einen Moment und versuche es erneut.")).toBeInTheDocument();
  });
});
