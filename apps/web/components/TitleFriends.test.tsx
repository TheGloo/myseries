import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TitleFriends } from "./TitleFriends";

function mockFetch(status: number, body?: unknown) {
  const fetchMock = vi.fn(
    async () =>
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function friend(username: string, overrides: Record<string, unknown> = {}) {
  return {
    user: { id: username, username, displayName: username.toUpperCase(), avatarUrl: null },
    status: "WATCHING",
    isNowWatching: false,
    watchedEpisodes: null,
    ...overrides,
  };
}

async function renderIt() {
  await act(async () => {
    render(<TitleFriends titleId="tv-1399" />);
  });
}

describe("TitleFriends", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt Freunde mit Status und Fortschritt und verlinkt die Profile", async () => {
    const fetchMock = mockFetch(200, {
      friends: [
        friend("bruno", { isNowWatching: true, watchedEpisodes: 5 }),
        friend("anna", { status: "WATCHED", watchedEpisodes: 1 }),
        friend("carla", { status: "PLANNED" }),
        { user: null, status: "PLANNED" },
      ],
    });
    await renderIt();

    expect(fetchMock).toHaveBeenCalledWith("/api/titles/tv-1399/friends", expect.anything());
    expect(
      screen.getByRole("heading", { name: "3 Freunde haben das auf der Liste" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /BRUNO/ })).toHaveAttribute("href", "/u/bruno");
    expect(screen.getByText("Schaut gerade · 5 Episoden")).toBeInTheDocument();
    expect(screen.getByText("Gesehen · 1 Episode")).toBeInTheDocument();
    expect(screen.getByText("Geplant")).toBeInTheDocument();
  });

  it("zeigt die Sterne der Freunde und ihren Durchschnitt", async () => {
    mockFetch(200, {
      friends: [
        friend("anna", { status: "WATCHED", stars: 5 }),
        friend("bruno", { status: "WATCHED", stars: 2 }),
        friend("carla", { status: "PLANNED", stars: 9 }),
      ],
    });
    await renderIt();

    expect(screen.getByRole("link", { name: /ANNA/ })).toContainElement(
      screen.getByRole("img", { name: "5 von 5 Sternen" }),
    );
    expect(screen.getByRole("img", { name: "2 von 5 Sternen" })).toBeInTheDocument();
    // Ungültige Werte werden verworfen: carla zählt nicht zum Durchschnitt.
    expect(screen.getByText("Im Schnitt 3.5 Sterne (2 Bewertungen)")).toBeInTheDocument();
  });

  it("zeigt nichts ohne Freunde oder bei einem Fehler", async () => {
    mockFetch(500);
    await renderIt();
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });
});
