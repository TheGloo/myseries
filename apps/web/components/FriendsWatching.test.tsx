import { act, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FriendsWatching } from "./FriendsWatching";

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

const entry = {
  user: { id: "u2", username: "anna", displayName: "Anna Muster", avatarUrl: null },
  nowWatching: {
    title: { id: "tv-95396", name: "Severance", posterPath: "/s.jpg", backdropPath: null },
    nextEpisode: {
      id: "e",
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
};

async function renderIt(hideWhenEmpty = false) {
  await act(async () => {
    render(<FriendsWatching hideWhenEmpty={hideWhenEmpty} />);
  });
}

describe("FriendsWatching", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt je Freund die Serie, den Stand und Links auf Profil und Titel", async () => {
    const fetchMock = mockFetch(200, { friends: [entry, { user: null }] });
    await renderIt();

    expect(fetchMock).toHaveBeenCalledWith("/api/friends/now-watching", expect.anything());
    const cards = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(cards).toHaveLength(1);
    const card = within(cards[0]!);
    expect(card.getByRole("link", { name: "Anna Muster" })).toHaveAttribute("href", "/u/anna");
    expect(card.getByRole("link", { name: "Severance" })).toHaveAttribute(
      "href",
      "/titles/tv-95396",
    );
    expect(card.getByText("bei Staffel 2, Episode 4")).toHaveClass("visually-hidden");
  });

  it("erklärt den leeren Zustand", async () => {
    mockFetch(200, { friends: [] });
    await renderIt();
    expect(screen.getByText(/Noch niemand aus deinem Freundeskreis/)).toBeInTheDocument();
  });

  it("blendet sich mit hideWhenEmpty ohne Einträge oder bei Fehlern aus", async () => {
    mockFetch(500);
    await renderIt(true);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });
});
