import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockApi, movieFixture, seriesFixture } from "@/test/api-mock";

import TitleRoute from "./page";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/session", () => ({ getCurrentUser: async () => null }));

async function renderTitle(id: string) {
  render(await TitleRoute({ params: Promise.resolve({ id }) }));
}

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
    expect(screen.getByText("Action, Science Fiction")).toBeInTheDocument();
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
    const backdrop = document.querySelector("img.backdrop-image");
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
    expect(screen.getByRole("heading", { name: "Staffeln" })).toBeInTheDocument();

    const seasons = document.querySelectorAll("details");
    expect(seasons).toHaveLength(2);
    expect(seasons[0]?.querySelector("summary")).toHaveTextContent("Staffel 1 (2 Episoden)");
    expect(seasons[1]?.querySelector("summary")).toHaveTextContent("Staffel 2 (1 Episode)");

    const rows = within(seasons[0] as HTMLElement).getAllByRole("row");
    // Kopfzeile + 2 Episoden
    expect(rows).toHaveLength(3);
    const first = within(rows[1]!).getAllByRole("cell");
    expect(first.map((cell) => cell.textContent)).toEqual([
      "1",
      "Der Winter naht",
      "17. April 2011",
      "1 Std. 2 Min.",
    ]);

    const missing = within(within(seasons[1] as HTMLElement).getAllByRole("row")[1]!).getAllByRole(
      "cell",
    );
    expect(missing.map((cell) => cell.textContent)).toEqual([
      "1",
      "Der Norden vergisst nicht",
      "–",
      "–",
    ]);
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
