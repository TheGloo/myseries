import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultList, mockWatchlistApi, otherList } from "@/test/watchlist-mock";

import { TitleAlertSettings } from "./TitleAlertSettings";
import { WatchlistButton } from "./WatchlistButton";

// MYS-69: Aktionen auf der Titel-Detailseite als klar erkennbare, per Tastatur bedienbare Buttons
// mit sichtbaren Zuständen (lädt, Fehler).

const preferences = {
  newSeason: true,
  newEpisode: false,
  releaseDate: true,
  emailEnabled: true,
  reminderDaysBefore: 2,
};

const overrides = {
  enabled: true,
  newSeason: null,
  newEpisode: null,
  releaseDate: null,
  reminderOverride: false,
  reminderDaysBefore: null,
};

describe("Titel-Detailseite: Aktionen", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt «Zur Watchlist» als primären, fokussierbaren Button mit Ladezustand", async () => {
    mockWatchlistApi((request) => {
      if (request.method === "GET" && request.url === "/api/watchlists") {
        return { body: { watchlists: [otherList, defaultList] } };
      }
      if (request.method === "GET" && request.url.endsWith("/watchlist-membership")) {
        return { body: { titleId: "movie-603", memberships: [] } };
      }
      return { status: 500, body: { error: { code: "X", message: "x" } } };
    });
    render(<WatchlistButton titlePublicId="movie-603" loggedIn />);

    expect(screen.getByRole("status")).toHaveTextContent("Watchlists werden geladen");
    const button = await screen.findByRole("button", { name: "Zur Watchlist" });
    expect(button.tagName).toBe("BUTTON");
    expect(button).toHaveAttribute("type", "submit");
    expect(button).toHaveClass("btn", "btn-primary");
    expect(button).not.toHaveAttribute("tabindex", "-1");
    button.focus();
    expect(button).toHaveFocus();

    // Fehlerzustand sichtbar als Alert.
    fireEvent.click(button);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("zeigt Alert-Aktionen als sekundäre, fokussierbare Buttons", async () => {
    mockWatchlistApi((request) => {
      if (request.method === "GET") {
        if (request.url === "/api/titles/tv-1399/alert-settings") {
          return {
            body: {
              titleId: "tv-1399",
              overrides: { ...overrides, newEpisode: true },
              isCustomized: true,
              effective: {
                enabled: true,
                newSeason: true,
                newEpisode: true,
                releaseDate: true,
                emailEnabled: true,
                reminderDaysBefore: 2,
              },
            },
          };
        }
        if (request.url === "/api/alerts/preferences") {
          return { body: preferences };
        }
        if (request.url === "/api/titles/tv-1399/watchlist-membership") {
          return {
            body: {
              titleId: "tv-1399",
              memberships: [
                {
                  watchlistId: "wl-default",
                  watchlistName: "Meine Watchlist",
                  isDefault: true,
                  itemId: "i1",
                  status: "PLANNED",
                },
              ],
            },
          };
        }
      }
      return { status: 500, body: { error: { code: "X", message: "x" } } };
    });
    render(<TitleAlertSettings titlePublicId="tv-1399" titleType="tv" loggedIn />);

    const save = await screen.findByRole("button", { name: "Speichern" });
    expect(save).toHaveClass("btn", "btn-secondary");
    expect(save).toHaveAttribute("type", "submit");
    const reset = screen.getByRole("button", { name: "Auf Standard zurücksetzen" });
    expect(reset).toHaveClass("btn");
    expect(reset).toHaveAttribute("type", "button");
    save.focus();
    expect(save).toHaveFocus();
    expect(screen.getByText("Alerts aktiv")).toHaveClass("badge");

    fireEvent.click(save);
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
  });
});
