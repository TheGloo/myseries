import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  defaultList,
  itemFixture,
  type MockRequest,
  mockWatchlistApi,
  requestsOf,
} from "@/test/watchlist-mock";

import { VoiceImport } from "./VoiceImport";

const planned = itemFixture("i1", "PLANNED", { name: "Breaking Bad", type: "tv", tmdbId: 1396 });

const searchResults: Record<string, unknown[]> = {
  "Breaking Bad": [
    {
      id: "tv-1396",
      type: "tv",
      tmdbId: 1396,
      name: "Breaking Bad",
      posterPath: null,
      releaseDate: "2008-01-20",
      overview: null,
    },
  ],
  Dark: [
    {
      id: "movie-1",
      type: "movie",
      tmdbId: 1,
      name: "Dark",
      posterPath: null,
      releaseDate: "2005-01-01",
      overview: null,
    },
    {
      id: "tv-70523",
      type: "tv",
      tmdbId: 70523,
      name: "Dark",
      posterPath: null,
      releaseDate: "2017-12-01",
      overview: null,
    },
  ],
  Xyzzy: [],
};

const darkTitle = {
  id: "c1",
  publicId: "tv-70523",
  type: "tv",
  tmdbId: 70523,
  name: "Dark",
  seasons: [1, 2, 3].map((seasonNumber) => ({
    seasonNumber,
    name: `Staffel ${seasonNumber}`,
    episodes: [],
  })),
};

function handler(request: MockRequest) {
  const url = new URL(request.url, "http://localhost");
  if (url.pathname === "/api/titles/search") {
    return {
      body: {
        page: 1,
        totalPages: 1,
        results: searchResults[url.searchParams.get("q") ?? ""] ?? [],
      },
    };
  }
  if (url.pathname.endsWith("/watchlist-membership")) {
    const titleId = url.pathname.split("/")[3];
    const memberships =
      titleId === "tv-1396"
        ? [
            {
              watchlistId: "wl-default",
              watchlistName: "Meine Watchlist",
              isDefault: true,
              itemId: "i1",
              status: "PLANNED",
            },
          ]
        : [];
    return { body: { titleId, memberships } };
  }
  if (url.pathname === "/api/titles/tv-70523") {
    return { body: darkTitle };
  }
  if (request.method === "PATCH") {
    return { body: { item: { ...planned, status: "WATCHED" } } };
  }
  if (request.method === "POST" && url.pathname === "/api/watchlists/wl-default/items") {
    const body = request.body as { titleId: string; status: string };
    return {
      status: 201,
      body: {
        item: {
          ...itemFixture("new", "WATCHING", { name: "Dark", type: "tv", tmdbId: 70523 }),
          status: body.status,
        },
      },
    };
  }
  if (request.method === "PUT") {
    return { status: 204 };
  }
  return { status: 404, body: {} };
}

describe("VoiceImport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("erkennt Titel, zeigt die Treffer und speichert erst nach Bestätigung", async () => {
    const fetchMock = mockWatchlistApi(handler);
    const onSaved = vi.fn();
    const onClose = vi.fn();
    render(
      <VoiceImport watchlist={defaultList} items={[planned]} onSaved={onSaved} onClose={onClose} />,
    );

    // Ohne Web Speech API (jsdom) bleibt die Texteingabe.
    expect(screen.getByText(/Dein Browser kann keine Spracheingabe/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Erkannter Text"), {
      target: { value: "Ich habe Breaking Bad gesehen, Dark Staffel 1 und 2 und Xyzzy" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Titel erkennen" }));

    const rows = await screen.findAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(requestsOf(fetchMock).every((request) => request.method === "GET")).toBe(true);

    // Breaking Bad: aus der Liste vorausgewählt, ganz gesehen.
    expect(within(rows[0]!).getByLabelText("Treffer für «Breaking Bad»")).toHaveValue("tv-1396");
    expect(within(rows[0]!).getByText("Ganz gesehen")).toBeInTheDocument();
    // Dark mit Staffelangabe: nur die Serie, nicht der Film.
    const darkSelect = within(rows[1]!).getByLabelText("Treffer für «Dark»");
    expect(darkSelect).toHaveValue("tv-70523");
    expect(within(darkSelect).queryByText(/Film/)).toBeNull();
    expect(within(rows[1]!).getByText("Läuft, gesehen: Staffeln 1–2")).toBeInTheDocument();
    // Kein Treffer.
    expect(within(rows[2]!).getByText("Kein passender Titel gefunden.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "2 Titel speichern" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());

    const writes = requestsOf(fetchMock).filter((request) => request.method !== "GET");
    expect(writes).toEqual([
      { method: "PATCH", url: "/api/watchlists/wl-default/items/i1", body: { status: "WATCHED" } },
      {
        method: "POST",
        url: "/api/watchlists/wl-default/items",
        body: { titleId: "tv-70523", status: "WATCHING" },
      },
      { method: "PUT", url: "/api/me/progress/titles/tv-70523/seasons/1", body: undefined },
      { method: "PUT", url: "/api/me/progress/titles/tv-70523/seasons/2", body: undefined },
    ]);
    expect(onSaved).toHaveBeenCalledWith(
      [
        expect.objectContaining({ id: "i1", status: "WATCHED" }),
        expect.objectContaining({ id: "new" }),
      ],
      "2 Titel nachgetragen.",
    );
  });

  it("lässt Titel überspringen", async () => {
    const fetchMock = mockWatchlistApi(handler);
    render(
      <VoiceImport watchlist={defaultList} items={[planned]} onSaved={vi.fn()} onClose={vi.fn()} />,
    );
    fireEvent.change(screen.getByLabelText("Erkannter Text"), {
      target: { value: "Breaking Bad" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Titel erkennen" }));
    const select = await screen.findByLabelText("Treffer für «Breaking Bad»");
    fireEvent.change(select, { target: { value: "" } });
    expect(screen.getByRole("button", { name: "0 Titel speichern" })).toBeDisabled();
    expect(requestsOf(fetchMock).some((request) => request.method !== "GET")).toBe(false);
  });

  it("meldet, wenn kein Titel erkannt wurde", () => {
    mockWatchlistApi(handler);
    render(<VoiceImport watchlist={defaultList} items={[]} onSaved={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Erkannter Text"), {
      target: { value: "ich habe schon gesehen" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Titel erkennen" }));
    expect(screen.getByRole("alert")).toHaveTextContent("keinen Titel erkannt");
  });

  it("speichert in der gewählten Kategorie und lässt sie pro Titel ändern", async () => {
    const fetchMock = mockWatchlistApi(handler);
    render(
      <VoiceImport watchlist={defaultList} items={[planned]} onSaved={vi.fn()} onClose={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Geplant" }));
    fireEvent.change(screen.getByLabelText("Erkannter Text"), {
      target: { value: "Breaking Bad und Dark Staffel 1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Titel erkennen" }));

    const darkCategory = await screen.findByLabelText("Kategorie für «Dark»");
    expect(darkCategory).toHaveValue("PLANNED");
    expect(screen.getByLabelText("Kategorie für «Breaking Bad»")).toHaveValue("PLANNED");
    fireEvent.change(darkCategory, { target: { value: "WATCHING" } });

    fireEvent.click(screen.getByRole("button", { name: "2 Titel speichern" }));
    await waitFor(() =>
      expect(requestsOf(fetchMock).filter((request) => request.method === "PUT")).toHaveLength(1),
    );
    const writes = requestsOf(fetchMock).filter((request) => request.method !== "GET");
    // Breaking Bad ist schon geplant: nichts zu ändern. Dark kommt auf «Läuft», Staffel 1 abgehakt.
    expect(writes).toEqual([
      {
        method: "POST",
        url: "/api/watchlists/wl-default/items",
        body: { titleId: "tv-70523", status: "WATCHING" },
      },
      { method: "PUT", url: "/api/me/progress/titles/tv-70523/seasons/1", body: undefined },
    ]);
  });
});
