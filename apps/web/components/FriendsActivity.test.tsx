import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FriendsActivity, INITIAL_VISIBLE } from "./FriendsActivity";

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

const user = { id: "u2", username: "anna", displayName: "Anna Muster", avatarUrl: null };

function entry(index: number, extra: Record<string, unknown> = {}) {
  return {
    id: `a${index}`,
    user,
    title: { id: `tv-${index + 1}`, type: "tv", name: `Serie ${index}`, posterPath: null },
    at: new Date(Date.now() - index * 60_000).toISOString(),
    episodes: {
      count: 3,
      first: { seasonNumber: 2, episodeNumber: 1, name: "Eins" },
      last: { seasonNumber: 2, episodeNumber: 3, name: "Drei" },
    },
    finished: false,
    score: null,
    ...extra,
  };
}

async function renderIt() {
  await act(async () => {
    render(<FriendsActivity />);
  });
}

describe("FriendsActivity", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt Freund, Tätigkeit, Titel, Episoden und Bewertung", async () => {
    const fetchMock = mockFetch(200, {
      items: [
        entry(0),
        entry(1, {
          title: { id: "movie-603", type: "movie", name: "Matrix", posterPath: null },
          episodes: null,
          finished: true,
          score: 9,
        }),
        { id: "kaputt" },
      ],
    });
    await renderIt();

    expect(fetchMock).toHaveBeenCalledWith("/api/friends/activity", expect.anything());
    expect(screen.getByRole("heading", { name: "Heute" })).toBeInTheDocument();
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);

    const first = within(items[0]!);
    expect(first.getByRole("link", { name: "Anna Muster" })).toHaveAttribute("href", "/u/anna");
    expect(first.getByText("hat 3 Folgen geschaut", { exact: false })).toBeInTheDocument();
    expect(first.getByRole("link", { name: "Serie 0" })).toHaveAttribute("href", "/titles/tv-1");
    expect(first.getByText("S2 · E1–E3")).toBeInTheDocument();

    const second = within(items[1]!);
    expect(second.getByText(/hat den Film gesehen und bewertet/)).toBeInTheDocument();
    expect(second.getByRole("img", { name: "9 von 10 Punkten" })).toBeInTheDocument();
  });

  it("zeigt zuerst nur einen Teil und den Rest auf Wunsch", async () => {
    mockFetch(200, { items: Array.from({ length: INITIAL_VISIBLE + 3 }, (_, i) => entry(i)) });
    await renderIt();
    expect(screen.getAllByRole("listitem")).toHaveLength(INITIAL_VISIBLE);
    fireEvent.click(screen.getByRole("button", { name: "3 weitere Aktivitäten anzeigen" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(INITIAL_VISIBLE + 3);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("erklärt den leeren Zustand und Fehler", async () => {
    mockFetch(200, { items: [] });
    await renderIt();
    expect(screen.getByText(/Hier erscheint, was deine Freunde/)).toBeInTheDocument();
  });

  it("meldet Fehler", async () => {
    mockFetch(500);
    await renderIt();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
