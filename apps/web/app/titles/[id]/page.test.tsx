import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AlertPreferences,
  TitleAlertOverrides,
  TitleAlertSettingsResponse,
} from "@/lib/alerts";
import type { Title } from "@/lib/api";
import type { PublicUser } from "@/lib/auth";
import { mockApi, movieFixture, seriesFixture } from "@/test/api-mock";
import { defaultList, itemFixture, mockWatchlistApi, requestsOf } from "@/test/watchlist-mock";

import TitleRoute from "./page";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
const session = vi.hoisted(() => ({ user: null as PublicUser | null }));
vi.mock("@/lib/session", () => ({ getCurrentUser: async () => session.user }));

const user: PublicUser = {
  id: "u1",
  email: "neo@example.com",
  username: "neo",
  displayName: "Neo",
  avatarUrl: null,
  createdAt: "2026-12-01T10:00:00.000Z",
};

async function renderTitle(id: string) {
  render(await TitleRoute({ params: Promise.resolve({ id }) }));
}

const preferences: AlertPreferences = {
  newSeason: true,
  newEpisode: true,
  releaseDate: true,
  emailEnabled: true,
  reminderDaysBefore: null,
};

const overrides: TitleAlertOverrides = {
  enabled: true,
  newSeason: null,
  newEpisode: null,
  releaseDate: null,
  reminderOverride: false,
  reminderDaysBefore: null,
};

function alertSettings(titleId: string, enabled = true): TitleAlertSettingsResponse {
  return {
    titleId,
    overrides: { ...overrides, enabled },
    isCustomized: !enabled,
    effective: {
      enabled,
      newSeason: enabled,
      newEpisode: enabled,
      releaseDate: enabled,
      emailEnabled: true,
      reminderDaysBefore: null,
    },
  };
}

/**
 * API-Mock für die eingeloggte Detailseite: beantwortet GET /titles/:id (Server) und die
 * Browser-Aufrufe unter /api/... ausschliesslich für die öffentliche ID. Aufrufe mit einer
 * anderen ID (z. B. der internen) beantwortet er wie die API mit 400.
 */
function loggedInApi(title: Title) {
  const publicId = title.publicId;
  return mockWatchlistApi((request) => {
    const { method, url } = request;
    if (method === "GET" && url === `http://localhost:3001/titles/${publicId}`) {
      return { body: title };
    }
    if (method === "GET" && url === "/api/watchlists") {
      return { body: { watchlists: [defaultList] } };
    }
    if (method === "GET" && url === `/api/titles/${publicId}/watchlist-membership`) {
      return { body: { titleId: publicId, memberships: [] } };
    }
    if (method === "GET" && url === `/api/titles/${publicId}/alert-settings`) {
      return { body: alertSettings(publicId) };
    }
    if (method === "PUT" && url === `/api/titles/${publicId}/alert-settings`) {
      return { body: alertSettings(publicId, false) };
    }
    if (method === "GET" && url === "/api/alerts/preferences") {
      return { body: preferences };
    }
    if (method === "GET" && url === `/api/me/progress/titles/${publicId}`) {
      return { body: { watchedEpisodeIds: ["ep-1-1"] } };
    }
    if (method === "POST" && url === "/api/watchlists/wl-default/items") {
      return {
        status: 201,
        body: { item: itemFixture("i1", "PLANNED", { name: title.name, type: title.type }) },
      };
    }
    return { status: 400, body: { error: { code: "BAD_REQUEST" } } };
  });
}

describe("Titel-Detailseite eingeloggt (öffentliche Titel-ID)", () => {
  beforeEach(() => {
    session.user = user;
  });

  afterEach(() => {
    session.user = null;
    vi.unstubAllGlobals();
  });

  it("lädt beim Film Watchlist und Benachrichtigungen mit der öffentlichen ID", async () => {
    expect(movieFixture.id).not.toBe(movieFixture.publicId);
    const fetchMock = loggedInApi(movieFixture);

    await renderTitle("movie-603");

    expect(await screen.findByRole("button", { name: "Zur Watchlist" })).toBeEnabled();
    expect(await screen.findByRole("checkbox", { name: "Alerts für diesen Titel" })).toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Zur Watchlist" }));
    expect(await screen.findByText("Zu «Meine Watchlist» hinzugefügt.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Alerts für diesen Titel" }));
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
    expect(
      await screen.findByText("Benachrichtigungen für diesen Titel gespeichert."),
    ).toBeInTheDocument();

    const requests = requestsOf(fetchMock);
    expect(requests.find((request) => request.method === "POST")?.body).toEqual({
      titleId: "movie-603",
      status: "PLANNED",
    });
    expect(requests.find((request) => request.method === "PUT")?.url).toBe(
      "/api/titles/movie-603/alert-settings",
    );
    expect(requests.some((request) => request.url.includes(movieFixture.id))).toBe(false);
  });

  it("lädt bei der Serie zusätzlich den Episodenfortschritt mit der öffentlichen ID", async () => {
    expect(seriesFixture.id).not.toBe(seriesFixture.publicId);
    const fetchMock = loggedInApi(seriesFixture);

    await renderTitle("tv-1399");

    expect(
      await screen.findByRole("checkbox", { name: "Episode 1: Der Winter naht" }),
    ).toBeChecked();
    expect(await screen.findByRole("button", { name: "Zur Watchlist" })).toBeEnabled();
    expect(await screen.findByRole("checkbox", { name: "Alerts für diesen Titel" })).toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    const urls = requestsOf(fetchMock).map((request) => request.url);
    expect(urls).toContain("/api/me/progress/titles/tv-1399");
    expect(urls).toContain("/api/titles/tv-1399/watchlist-membership");
    expect(urls).toContain("/api/titles/tv-1399/alert-settings");
    expect(urls.some((url) => url.includes(seriesFixture.id))).toBe(false);
  });
});

describe("Titel-Detailseite", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt die Details eines Films", async () => {
    const fetchMock = mockApi(() => ({ body: movieFixture }));

    await renderTitle("movie-603");

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("http://localhost:3001/titles/movie-603");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("The Matrix");
    expect(screen.getByText("Film")).toBeInTheDocument();
    expect(screen.getByText("(1999)")).toBeInTheDocument();
    const genres = screen.getByRole("list", { name: "Genres" });
    expect(
      within(genres)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Action", "Science Fiction"]);
    expect(screen.getByText("Erscheinungsdatum")).toBeInTheDocument();
    expect(screen.getByText("31. März 1999")).toBeInTheDocument();
    expect(screen.getByText("2 Std. 16 Min.")).toBeInTheDocument();
    // Nicht eingeloggt: statt «Zur Watchlist» ein Link zum Login.
    expect(screen.getByRole("link", { name: "Melde dich an" })).toHaveAttribute(
      "href",
      "/login?next=%2Ftitles%2Fmovie-603",
    );
    expect(screen.queryByRole("button", { name: "Zur Watchlist" })).not.toBeInTheDocument();
    // Alert-Einstellungen nur für eingeloggte User.
    expect(screen.queryByRole("heading", { name: "Benachrichtigungen" })).not.toBeInTheDocument();
    expect(screen.getByText("Veröffentlicht")).toBeInTheDocument();
    expect(
      screen.getByText("Ein Hacker erfährt die Wahrheit über seine Realität."),
    ).toBeInTheDocument();

    const poster = screen.getByRole("img", { name: "Poster von The Matrix" });
    expect(decodeURIComponent(poster.getAttribute("src") ?? "")).toContain(
      "https://image.tmdb.org/t/p/w500/matrix.jpg",
    );
    const backdrop = screen.getByTestId("title-backdrop").querySelector("img");
    expect(backdrop).toHaveAttribute("alt", "");
    expect(decodeURIComponent(backdrop?.getAttribute("src") ?? "")).toContain(
      "https://image.tmdb.org/t/p/w1280/matrix-backdrop.jpg",
    );
    expect(screen.queryByRole("heading", { name: "Staffeln" })).not.toBeInTheDocument();
  });

  it("zeigt bei Serien die Staffeln als aufklappbare Liste mit Episoden", async () => {
    mockApi(() => ({ body: seriesFixture }));

    await renderTitle("tv-1399");

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Game of Thrones");
    expect(screen.getByText("Serie")).toBeInTheDocument();
    expect(screen.getByText("Beendet")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Kein Poster für Game of Thrones" }),
    ).toBeInTheDocument();
    // Ohne Backdrop: kein Backdrop-Bereich, nur das Poster bzw. der Platzhalter.
    expect(screen.queryByTestId("title-backdrop")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Staffeln" })).toBeInTheDocument();

    const seasons = document.querySelectorAll("details");
    expect(seasons).toHaveLength(2);
    expect(seasons[0]?.querySelector("summary")).toHaveTextContent("Staffel 1 (2 Episoden)");
    expect(seasons[1]?.querySelector("summary")).toHaveTextContent("Staffel 2 (1 Episode)");

    const episodes = within(seasons[0] as HTMLElement).getAllByRole("listitem");
    expect(episodes).toHaveLength(2);
    expect(episodes[0]).toHaveTextContent("Episode 1: Der Winter naht");
    expect(episodes[0]).toHaveTextContent("Ausstrahlung: 17. April 2011");
    expect(episodes[0]).toHaveTextContent("Laufzeit: 1 Std. 2 Min.");

    const missing = within(seasons[1] as HTMLElement).getAllByRole("listitem")[0]!;
    expect(missing).toHaveTextContent("Episode 1: Der Norden vergisst nicht");
    expect(missing).toHaveTextContent("Ausstrahlung: –");
    expect(missing).toHaveTextContent("Laufzeit: –");
  });

  it("löst bei unbekannter ID die 404-Seite aus", async () => {
    mockApi(() => ({ status: 404, body: { message: "Titel nicht gefunden" } }));

    await expect(renderTitle("movie-999999")).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("löst bei ungültiger ID die 404-Seite aus, ohne die API aufzurufen", async () => {
    const fetchMock = mockApi(() => ({ body: movieFixture }));

    await expect(renderTitle("abc")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("zeigt einen Fehlerzustand, wenn die API nicht verfügbar ist", async () => {
    mockApi(() => ({ status: 502, body: { message: "TMDB ist nicht erreichbar" } }));

    await renderTitle("movie-603");

    expect(screen.getByRole("alert")).toHaveTextContent("konnten gerade nicht geladen werden");
  });

  it("zeigt den Fehlerzustand, wenn die API-Anfrage in ein Timeout läuft", async () => {
    mockApi(() => new DOMException("The operation timed out.", "TimeoutError"));

    await renderTitle("movie-603");

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Titel nicht verfügbar");
    expect(screen.getByRole("alert")).toHaveTextContent("konnten gerade nicht geladen werden");
  });
});
