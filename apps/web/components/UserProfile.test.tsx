import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SharedWatchlist, UserProfile as Profile, UserStats } from "@/lib/users";

import { UserProfile } from "./UserProfile";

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

function requestedUrls(fetchMock: ReturnType<typeof vi.fn>): string[] {
  return fetchMock.mock.calls.map((call) => String(call[0]));
}

const annaProfile: Profile = {
  id: "u1",
  username: "anna",
  displayName: "Anna Muster",
  avatarUrl: "https://example.com/anna.png",
  memberSince: "2026-03-01T10:00:00.000Z",
  relation: "none",
  isSelf: true,
  can: { stats: true, watchlists: true },
};

const brunoProfile: Profile = {
  id: "u2",
  username: "bruno",
  displayName: "Bruno Beispiel",
  avatarUrl: "http://example.com/unsicher.png",
  memberSince: "2026-05-10T10:00:00.000Z",
  relation: "friends",
  isSelf: false,
  can: { stats: true, watchlists: true },
};

function activity(values: [number, number][]): UserStats["activity"] {
  return values.map(([episodes, movies], index) => {
    const week = 39 + index;
    return {
      week: `2026-W${String(week).padStart(2, "0")}`,
      weekStart: `2026-09-${String(21 + index).padStart(2, "0")}`,
      episodes,
      movies,
    };
  });
}

const annaStats: UserStats = {
  moviesWatched: 12,
  seriesWatched: 3,
  seriesStarted: 2,
  episodesWatched: 140,
  watchTimeHours: 120.5,
  watchTimeIncomplete: true,
  topGenres: [
    { genre: "Drama", count: 8 },
    { genre: "Krimi", count: 4 },
  ],
  activity: activity([
    [0, 0],
    [2, 1],
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
    [4, 0],
    [1, 0],
  ]),
  currentlyWatching: [
    {
      titleId: "tv-1399",
      name: "Game of Thrones",
      posterPath: null,
      watchedEpisodes: 5,
      totalEpisodes: 73,
      lastWatchedAt: "2026-12-01T20:00:00.000Z",
    },
  ],
};

const brunoStats: UserStats = {
  moviesWatched: 30,
  seriesWatched: 7,
  seriesStarted: 1,
  episodesWatched: 400,
  watchTimeHours: 310,
  watchTimeIncomplete: false,
  topGenres: [{ genre: "Komödie", count: 11 }],
  activity: activity(Array.from({ length: 12 }, () => [1, 1] as [number, number])),
  currentlyWatching: [],
};

const emptyStats: UserStats = {
  moviesWatched: 0,
  seriesWatched: 0,
  seriesStarted: 0,
  episodesWatched: 0,
  watchTimeHours: 0,
  watchTimeIncomplete: false,
  topGenres: [],
  activity: activity(Array.from({ length: 12 }, () => [0, 0] as [number, number])),
  currentlyWatching: [],
};

/** Eintrag von GET /users/:username/watchlists wie ihn die API liefert. */
function sharedList(overrides: Partial<SharedWatchlist> = {}): SharedWatchlist {
  return {
    id: "w1",
    name: "Standard",
    isDefault: true,
    itemCount: 3,
    previewPosters: [],
    ...overrides,
  };
}

function figure(label: string): HTMLElement {
  const term = screen.getByText(label, { selector: "dt" });
  return term.parentElement as HTMLElement;
}

describe("UserProfile", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt die eigene Seite mit Stats und ohne Vergleich", async () => {
    const fetchMock = mockRoutes({
      "/api/users/anna/profile": { body: annaProfile },
      "/api/users/anna/stats": { body: annaStats },
    });

    render(<UserProfile username="anna" viewerUsername="anna" />);

    expect(await screen.findByRole("heading", { level: 1, name: "Anna Muster" })).toBeVisible();
    expect(screen.getByText("@anna")).toBeInTheDocument();
    expect(screen.getByText("Mitglied seit 1. März 2026")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Profil bearbeiten" })).toHaveAttribute(
      "href",
      "/profil",
    );

    const avatar = screen.getByRole("img", { name: "Avatar von Anna Muster" });
    expect(avatar).toHaveAttribute("src", "https://example.com/anna.png");
    expect(avatar).toHaveAttribute("referrerpolicy", "no-referrer");

    expect(screen.getByRole("heading", { name: "Statistiken" })).toBeInTheDocument();
    expect(within(figure("Filme gesehen")).getByText("12")).toBeInTheDocument();
    expect(within(figure("Serien gesehen")).getByText("3")).toBeInTheDocument();
    expect(within(figure("Serien begonnen")).getByText("2")).toBeInTheDocument();
    expect(within(figure("Episoden gesehen")).getByText("140")).toBeInTheDocument();
    expect(figure("Sehzeit")).toHaveTextContent("120.5 Std. (geschätzt)");
    expect(screen.getByText(/für einige Titel fehlen Laufzeitangaben/)).toBeInTheDocument();

    const genres = screen.getByRole("list", { name: "Top-Genres" });
    expect(
      within(genres)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Drama (8)", "Krimi (4)"]);

    const chart = screen.getByRole("list", { name: "Aktivität der letzten 12 Wochen" });
    const weeks = within(chart).getAllByRole("listitem");
    expect(weeks).toHaveLength(12);
    expect(weeks[1]).toHaveAttribute("aria-label", "KW 40: 2 Episoden, 1 Filme");
    // Höchster Wert (4 + 0) ergibt 100 %, 2 + 1 ergibt 75 %.
    expect(weeks[10]?.querySelector("[style]")).toHaveStyle({ height: "100%" });
    expect(weeks[1]?.querySelector("[style]")).toHaveStyle({ height: "75%" });

    const running = screen.getByRole("list", { name: "Aktuell laufende Serien" });
    expect(within(running).getByRole("link", { name: "Game of Thrones" })).toHaveAttribute(
      "href",
      "/titles/tv-1399",
    );
    expect(within(running).getByText("5 / 73 Episoden")).toBeInTheDocument();
    const progress = within(running).getByRole("progressbar", {
      name: "Fortschritt Game of Thrones",
    });
    expect(progress).toHaveAttribute("value", "5");
    expect(progress).toHaveAttribute("max", "73");

    expect(screen.queryByRole("heading", { name: "Vergleich" })).not.toBeInTheDocument();
    expect(requestedUrls(fetchMock)).toEqual([
      "/api/users/anna/profile",
      "/api/users/anna/stats",
      "/api/users/anna/ratings",
      "/api/users/anna/activity",
    ]);
  });

  it("zeigt «Zuletzt geschaut» mit den Aktivitäten des Profils", async () => {
    mockRoutes({
      "/api/users/bruno/profile": { body: brunoProfile },
      "/api/users/bruno/activity": {
        body: {
          items: [
            {
              id: "a1",
              title: { id: "tv-1399", type: "tv", name: "Game of Thrones", posterPath: null },
              at: new Date().toISOString(),
              episodes: {
                count: 2,
                first: { seasonNumber: 1, episodeNumber: 1, name: "Eins" },
                last: { seasonNumber: 1, episodeNumber: 2, name: "Zwei" },
              },
              finished: false,
              score: null,
            },
          ],
        },
      },
    });

    render(<UserProfile username="bruno" viewerUsername="anna" />);

    const section = (await screen.findByRole("heading", { name: "Zuletzt geschaut" })).closest(
      "section",
    )!;
    expect(within(section).getByText("2 Folgen geschaut")).toBeInTheDocument();
    expect(within(section).getByRole("link", { name: "Game of Thrones" })).toHaveAttribute(
      "href",
      "/titles/tv-1399",
    );
  });

  it("zeigt auf der Freundesseite den Vergleich mit den eigenen Stats", async () => {
    const fetchMock = mockRoutes({
      "/api/users/bruno/profile": { body: brunoProfile },
      "/api/users/bruno/stats": { body: brunoStats },
      "/api/users/anna/stats": { body: annaStats },
    });

    render(<UserProfile username="bruno" viewerUsername="anna" />);

    expect(await screen.findByRole("heading", { name: "Vergleich" })).toBeInTheDocument();
    expect(screen.getByText("Befreundet")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Profil bearbeiten" })).not.toBeInTheDocument();
    // Avatar nur mit https; sonst Platzhalter ohne Bild.
    expect(screen.queryByRole("img", { name: /Avatar/ })).not.toBeInTheDocument();
    expect(screen.getByText("Keine laufenden Serien.")).toBeInTheDocument();

    const table = screen.getByRole("table");
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent);
    expect(headers).toEqual(["Kennzahl", "Du", "Bruno Beispiel"]);
    const rows = within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => Array.from(row.querySelectorAll("th, td"), (cell) => cell.textContent));
    expect(rows).toEqual([
      ["Filme", "12", "30"],
      ["Serien", "3", "7"],
      ["Episoden", "140", "400"],
      ["Sehzeit (geschätzt)", "120.5 Std.", "310 Std."],
      ["Top-Genre", "Drama", "Komödie"],
    ]);
    expect(requestedUrls(fetchMock).sort()).toEqual([
      "/api/users/anna/stats",
      "/api/users/bruno/activity",
      "/api/users/bruno/profile",
      "/api/users/bruno/ratings",
      "/api/users/bruno/stats",
      "/api/users/bruno/watchlists",
    ]);
  });

  it("zeigt für anonyme Betrachter Stats, aber keinen Vergleich und keinen Beziehungsstatus", async () => {
    const fetchMock = mockRoutes({
      "/api/users/bruno/profile": { body: { ...brunoProfile, relation: "none" } },
      "/api/users/bruno/stats": { body: brunoStats },
    });

    render(<UserProfile username="bruno" viewerUsername={null} />);

    expect(await screen.findByRole("heading", { name: "Statistiken" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Vergleich" })).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText("Nicht befreundet")).not.toBeInTheDocument();
    expect(requestedUrls(fetchMock)).toEqual([
      "/api/users/bruno/profile",
      "/api/users/bruno/stats",
      "/api/users/bruno/watchlists",
      "/api/users/bruno/ratings",
      "/api/users/bruno/activity",
    ]);
  });

  it("zeigt bei can.watchlists die freigegebenen Listen mit Anzahl und Link auf das Detail", async () => {
    mockRoutes({
      "/api/users/bruno/profile": {
        body: { ...brunoProfile, can: { stats: false, watchlists: true } },
      },
      "/api/users/bruno/watchlists": {
        body: [
          sharedList({ previewPosters: ["/a.jpg", "/b.jpg", "/c.jpg"] }),
          sharedList({ id: "w 2", name: "Krimis", isDefault: false, itemCount: 1 }),
        ],
      },
    });

    render(<UserProfile username="bruno" viewerUsername="anna" />);

    const list = await screen.findByRole("list", { name: "Watchlists" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByRole("link", { name: "Standard" })).toHaveAttribute(
      "href",
      "/u/bruno/watchlists/w1",
    );
    expect(rows[0]).toHaveTextContent("3 Einträge");
    expect(within(rows[1]!).getByRole("link", { name: "Krimis" })).toHaveAttribute(
      "href",
      "/u/bruno/watchlists/w%202",
    );
    expect(rows[1]).toHaveTextContent("1 Eintrag");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Statistiken" })).not.toBeInTheDocument();
  });

  /** Rendert die Freundesseite mit den gegebenen Listen und liefert die Postervorschauen. */
  async function sharedPreviews(lists: unknown[]) {
    mockRoutes({
      "/api/users/bruno/profile": {
        body: { ...brunoProfile, can: { stats: false, watchlists: true } },
      },
      "/api/users/bruno/watchlists": { body: lists },
    });
    render(<UserProfile username="bruno" viewerUsername="anna" />);
    await screen.findByRole("list", { name: "Watchlists" });
    return screen.getAllByTestId("poster-preview").map((preview) => ({
      preview,
      images: Array.from(preview.querySelectorAll("img")),
      filled: preview.querySelectorAll('[data-slot="filled"]').length,
      empty: preview.querySelectorAll('[data-slot="empty"]').length,
    }));
  }

  it("zeigt in den Listenkarten Poster aus previewPosters (3 Bilder, 1 leerer Platz)", async () => {
    const [first] = await sharedPreviews([
      sharedList({ previewPosters: ["/a.jpg", "/b.jpg", "/c.jpg"] }),
    ]);

    expect(first!.preview).toHaveAttribute("aria-hidden", "true");
    expect(first!.preview.children).toHaveLength(4);
    expect(first!.images).toHaveLength(3);
    for (const image of first!.images) {
      expect(image).toHaveAttribute("alt", "");
    }
    expect(decodeURIComponent(first!.images[0]!.getAttribute("src") ?? "")).toContain(
      "https://image.tmdb.org/t/p/w185/a.jpg",
    );
    expect(first!.filled).toBe(0);
    expect(first!.empty).toBe(1);
  });

  it("leere Liste: keine Bilder, 4 leere Plätze", async () => {
    const [first] = await sharedPreviews([sharedList({ itemCount: 0 })]);

    expect(first!.images).toHaveLength(0);
    expect(first!.filled).toBe(0);
    expect(first!.empty).toBe(4);
  });

  it("Einträge ohne Poster erscheinen als gefüllte Platzhalter, nicht als Bild", async () => {
    const [first] = await sharedPreviews([
      sharedList({ itemCount: 3, previewPosters: ["/nur-eins.jpg"] }),
    ]);

    expect(first!.images).toHaveLength(1);
    expect(first!.filled).toBe(2);
    expect(first!.empty).toBe(1);
  });

  it("toleriert fehlendes oder ungültiges previewPosters (Platzhalter nach itemCount)", async () => {
    const legacy: Record<string, unknown> = { ...sharedList({ itemCount: 5 }) };
    delete legacy.previewPosters;
    const [missing, invalid] = await sharedPreviews([
      legacy,
      { ...sharedList({ id: "w3", name: "Kaputt", itemCount: 2 }), previewPosters: "x" },
    ]);

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(missing!.images).toHaveLength(0);
    expect(missing!.filled).toBe(4);
    expect(missing!.empty).toBe(0);
    expect(invalid!.images).toHaveLength(0);
    expect(invalid!.filled).toBe(2);
    expect(invalid!.empty).toBe(2);
  });

  it("blendet den Watchlists-Bereich ohne can.watchlists aus und lädt keine Listen", async () => {
    const fetchMock = mockRoutes({
      "/api/users/bruno/profile": {
        body: { ...brunoProfile, can: { stats: false, watchlists: false } },
      },
    });

    render(<UserProfile username="bruno" viewerUsername="anna" />);

    expect(await screen.findByRole("heading", { level: 1, name: "Bruno Beispiel" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Watchlists" })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Bruno Beispiel hat keine Statistiken und keine Watchlists für dich freigegeben.",
      ),
    ).toBeInTheDocument();
    // Avatar ohne https-URL: Initialen aus dem Anzeigenamen.
    expect(screen.getByText("BB")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("@bruno")).toBeInTheDocument();
    expect(requestedUrls(fetchMock)).toEqual(["/api/users/bruno/profile"]);
  });

  it("zeigt einen leeren Zustand ohne freigegebene Watchlists", async () => {
    mockRoutes({
      "/api/users/bruno/profile": {
        body: { ...brunoProfile, can: { stats: false, watchlists: true } },
      },
      "/api/users/bruno/watchlists": { body: [] },
    });

    render(<UserProfile username="bruno" viewerUsername="anna" />);

    expect(await screen.findByText("Keine Watchlists.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Watchlists" })).not.toBeInTheDocument();
  });

  it("meldet einen Fehler im Watchlists-Bereich, wenn die Listen nicht geladen werden", async () => {
    mockRoutes({
      "/api/users/bruno/profile": {
        body: { ...brunoProfile, can: { stats: false, watchlists: true } },
      },
      "/api/users/bruno/watchlists": { status: 500, body: { error: { code: "INTERNAL" } } },
    });

    render(<UserProfile username="bruno" viewerUsername="anna" />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Die Watchlists konnten nicht geladen werden.",
    );
  });

  it("verlinkt auf dem eigenen Profil auf /watchlists statt Listen read-only zu laden", async () => {
    const fetchMock = mockRoutes({
      "/api/users/anna/profile": {
        body: { ...annaProfile, can: { stats: false, watchlists: true } },
      },
    });

    render(<UserProfile username="anna" viewerUsername="anna" />);

    expect(await screen.findByRole("link", { name: "Meine Watchlists verwalten" })).toHaveAttribute(
      "href",
      "/watchlists",
    );
    expect(screen.queryByRole("list", { name: "Watchlists" })).not.toBeInTheDocument();
    expect(requestedUrls(fetchMock)).toEqual([
      "/api/users/anna/profile",
      "/api/users/anna/ratings",
      "/api/users/anna/activity",
    ]);
  });

  it("zeigt freigegebene Bewertungen mit Durchschnitt und Punkten", async () => {
    mockRoutes({
      "/api/users/bruno/profile": {
        body: { ...brunoProfile, can: { stats: false, watchlists: true } },
      },
      "/api/users/bruno/watchlists": { body: [] },
      "/api/users/bruno/ratings": {
        body: {
          total: 2,
          average: 7.5,
          ratings: [
            {
              score: 10,
              ratedAt: "2026-12-01T10:00:00.000Z",
              title: {
                id: "movie-603",
                type: "movie",
                name: "Matrix",
                posterPath: null,
                releaseDate: "1999-03-31",
              },
            },
            {
              score: 5,
              ratedAt: "2026-11-01T10:00:00.000Z",
              title: { id: "tv-1", type: "tv", name: "Serie", posterPath: null, releaseDate: null },
            },
          ],
        },
      },
    });

    render(<UserProfile username="bruno" viewerUsername="anna" />);

    expect(await screen.findByRole("heading", { name: "Bewertungen" })).toBeInTheDocument();
    expect(screen.getByText(/2 Bewertungen/)).toHaveTextContent("im Schnitt");
    expect(screen.getByText("7.5")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Bewertungen von Bruno Beispiel" });
    expect(within(list).getByRole("link", { name: /Matrix/ })).toHaveAttribute(
      "href",
      "/titles/movie-603",
    );
    expect(within(list).getByRole("img", { name: "10 von 10 Punkten" })).toBeInTheDocument();
    expect(within(list).getByRole("img", { name: "5 von 10 Punkten" })).toBeInTheDocument();
  });

  it("zeigt ohne Stats-Freigabe keinen Stats-Bereich und lädt keine Stats", async () => {
    const fetchMock = mockRoutes({
      "/api/users/bruno/profile": {
        body: { ...brunoProfile, relation: "outgoing", can: { stats: false, watchlists: false } },
      },
    });

    render(<UserProfile username="bruno" viewerUsername="anna" />);

    expect(await screen.findByRole("heading", { level: 1, name: "Bruno Beispiel" })).toBeVisible();
    expect(screen.getByText("Freundschaftsanfrage gesendet")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Statistiken" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Vergleich" })).not.toBeInTheDocument();
    expect(requestedUrls(fetchMock)).toEqual(["/api/users/bruno/profile"]);
  });

  it("zeigt bei 404 die Ansicht «Profil nicht gefunden oder nicht freigegeben»", async () => {
    mockRoutes({
      "/api/users/geheim/profile": { status: 404, body: { error: { code: "NOT_FOUND" } } },
    });

    render(<UserProfile username="geheim" viewerUsername={null} />);

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Profil nicht gefunden oder nicht freigegeben",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Statistiken" })).not.toBeInTheDocument();
  });

  it("zeigt leere Stats mit 0-Werten ohne Fehler", async () => {
    mockRoutes({
      "/api/users/anna/profile": { body: { ...annaProfile, avatarUrl: null } },
      "/api/users/anna/stats": { body: emptyStats },
    });

    render(<UserProfile username="anna" viewerUsername="anna" />);

    expect(await screen.findByRole("heading", { name: "Statistiken" })).toBeInTheDocument();
    expect(within(figure("Filme gesehen")).getByText("0")).toBeInTheDocument();
    expect(within(figure("Episoden gesehen")).getByText("0")).toBeInTheDocument();
    expect(figure("Sehzeit")).toHaveTextContent("0 Std. (geschätzt)");
    expect(screen.getByText("Noch keine Genres.")).toBeInTheDocument();
    expect(screen.getByText("Keine laufenden Serien.")).toBeInTheDocument();
    const weeks = within(
      screen.getByRole("list", { name: "Aktivität der letzten 12 Wochen" }),
    ).getAllByRole("listitem");
    expect(weeks).toHaveLength(12);
    for (const week of weeks) {
      expect(week.querySelector("[style]")).toHaveStyle({ height: "0%" });
    }
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("vergleicht mit unvollständigen Stats-Antworten ohne Fehler", async () => {
    mockRoutes({
      "/api/users/bruno/profile": { body: brunoProfile },
      "/api/users/bruno/stats": { body: {} },
      "/api/users/anna/stats": { body: emptyStats },
    });

    render(<UserProfile username="bruno" viewerUsername="anna" />);

    const table = await screen.findByRole("table");
    const genreRow = within(table).getByRole("rowheader", { name: "Top-Genre" }).closest("tr");
    expect(genreRow).toHaveTextContent("Top-Genre––");
    expect(screen.getByText("Keine Aktivität.")).toBeInTheDocument();
  });

  it("meldet einen Fehler, wenn die API nicht erreichbar ist", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Netzwerkfehler");
      }),
    );

    render(<UserProfile username="anna" viewerUsername="anna" />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Das Profil konnte gerade nicht geladen werden.",
    );
  });

  it("zeigt auf fremden Profilen, welche Serie gerade geschaut wird", async () => {
    mockRoutes({
      "/api/users/bruno/profile": {
        body: {
          ...brunoProfile,
          nowWatching: {
            title: {
              id: "tv-95396",
              name: "Severance",
              posterPath: "/s.jpg",
              backdropPath: "/b.jpg",
            },
            nextEpisode: {
              id: "e1",
              seasonNumber: 2,
              episodeNumber: 4,
              name: "Woe's Hollow",
              airDate: "2025-02-07T00:00:00.000Z",
              runtime: 50,
            },
            upcomingEpisode: null,
            watchedCount: 12,
            airedCount: 19,
            since: "2026-12-10T10:00:00.000Z",
          },
        },
      },
      "/api/users/bruno/stats": { body: brunoStats },
      "/api/users/bruno/watchlists": { body: [] },
    });

    render(<UserProfile username="bruno" viewerUsername={null} />);

    const card = (
      await screen.findByRole("heading", { name: "Bruno Beispiel schaut gerade" })
    ).closest("section") as HTMLElement;
    expect(within(card).getByRole("link", { name: "Severance" })).toHaveAttribute(
      "href",
      "/titles/tv-95396",
    );
    expect(within(card).getByText("S2 · E4")).toBeInTheDocument();
    expect(within(card).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "12");
  });

  it("lädt auf dem eigenen Profil ohne Auswahl zum Festlegen ein", async () => {
    mockRoutes({
      "/api/users/anna/profile": { body: { ...annaProfile, nowWatching: null } },
      "/api/users/anna/stats": { body: annaStats },
    });

    render(<UserProfile username="anna" viewerUsername="anna" />);

    expect(await screen.findByRole("link", { name: "Serie festlegen" })).toHaveAttribute(
      "href",
      "/profil#schaue-ich-gerade",
    );
  });

  it("zeigt die Lieblingsserie mit Jahr, Genres und Bewertung", async () => {
    mockRoutes({
      "/api/users/bruno/profile": {
        body: {
          ...brunoProfile,
          favoriteSeries: {
            id: "tv-1396",
            name: "Breaking Bad",
            posterPath: "/bb.jpg",
            backdropPath: null,
            genres: ["Drama", "Krimi"],
            year: 2008,
            score: 10,
          },
        },
      },
      "/api/users/bruno/stats": { body: brunoStats },
      "/api/users/bruno/watchlists": { body: [] },
    });

    render(<UserProfile username="bruno" viewerUsername={null} />);

    const card = (
      await screen.findByRole("heading", { name: "Lieblingsserie von Bruno Beispiel" })
    ).closest("section") as HTMLElement;
    expect(within(card).getByRole("link", { name: "Breaking Bad" })).toHaveAttribute(
      "href",
      "/titles/tv-1396",
    );
    expect(within(card).getByText("2008 · Drama · Krimi")).toBeInTheDocument();
    expect(card).toHaveTextContent("10/10 Punkte");
  });

  it("lädt im eigenen Profil ohne Lieblingsserie zum Wählen ein", async () => {
    mockRoutes({
      "/api/users/anna/profile": { body: { ...annaProfile, favoriteSeries: null } },
      "/api/users/anna/stats": { body: annaStats },
    });

    render(<UserProfile username="anna" viewerUsername="anna" />);

    expect(await screen.findByRole("link", { name: "Lieblingsserie wählen" })).toHaveAttribute(
      "href",
      "/profil#lieblingsserie",
    );
  });
});
