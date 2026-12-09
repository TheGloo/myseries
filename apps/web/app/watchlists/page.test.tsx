import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultList, itemFixture, otherList } from "@/test/watchlist-mock";

import WatchlistRoute from "./[id]/page";
import WatchlistsPage from "./page";

const getWatchlists = vi.fn();
const getWatchlist = vi.fn();

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/watchlists-server", () => ({
  getWatchlists: () => getWatchlists(),
  getWatchlist: (id: string) => getWatchlist(id),
}));

function renderDetail(id: string, status?: string) {
  return WatchlistRoute({
    params: Promise.resolve({ id }),
    searchParams: Promise.resolve(status === undefined ? {} : { status }),
  });
}

describe("Watchlist-Seiten", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("/watchlists rendert die Listen", async () => {
    getWatchlists.mockResolvedValue([defaultList, otherList]);
    render(await WatchlistsPage());

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Watchlists");
    expect(screen.getByRole("link", { name: "Wochenende" })).toHaveAttribute(
      "href",
      "/watchlists/wl-2",
    );
  });

  it("/watchlists leitet bei ungültiger Session zum Login", async () => {
    getWatchlists.mockResolvedValue(null);
    await expect(WatchlistsPage()).rejects.toThrow("NEXT_REDIRECT:/login?next=%2Fwatchlists");
  });

  it("/watchlists zeigt einen Fehler, wenn die API nicht antwortet", async () => {
    getWatchlists.mockResolvedValue(undefined);
    render(await WatchlistsPage());
    expect(screen.getByRole("alert")).toHaveTextContent("konnten nicht geladen werden");
  });

  it("/watchlists/[id]?status=watching zeigt nur passende Einträge", async () => {
    getWatchlists.mockResolvedValue([defaultList, otherList]);
    getWatchlist.mockResolvedValue({
      watchlist: defaultList,
      items: [
        itemFixture("i1", "PLANNED", { name: "The Matrix" }),
        itemFixture("i2", "WATCHING", { name: "Game of Thrones", type: "tv", tmdbId: 1399 }),
      ],
    });
    render(await renderDetail("wl-default", "watching"));

    expect(getWatchlist).toHaveBeenCalledWith("wl-default");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Meine Watchlist Standard");
    expect(screen.getByRole("link", { name: /Game of Thrones/ })).toHaveAttribute(
      "href",
      "/titles/tv-1399",
    );
    expect(screen.queryByRole("link", { name: /The Matrix/ })).not.toBeInTheDocument();
  });

  it("/watchlists/[id] löst bei fremder oder unbekannter Liste die 404-Seite aus", async () => {
    getWatchlists.mockResolvedValue([defaultList]);
    getWatchlist.mockResolvedValue("not-found");
    await expect(renderDetail("fremd")).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("/watchlists/[id] leitet bei ungültiger Session mit Filter zum Login", async () => {
    getWatchlists.mockResolvedValue(null);
    getWatchlist.mockResolvedValue(null);
    await expect(renderDetail("wl-default", "watched")).rejects.toThrow(
      "NEXT_REDIRECT:/login?next=%2Fwatchlists%2Fwl-default%3Fstatus%3Dwatched",
    );
  });
});
