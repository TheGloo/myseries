import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { UpNextItem } from "@/lib/up-next";

import { ContinueWatching } from "./ContinueWatching";

function item(id: number, overrides: Partial<UpNextItem> = {}): UpNextItem {
  return {
    title: { id: `tv-${id}`, name: `Serie ${id}`, posterPath: `/p${id}.jpg`, backdropPath: null },
    nextEpisode: {
      id: `ep-${id}-5`,
      seasonNumber: 2,
      episodeNumber: 5,
      name: "Der Plan",
      airDate: "2026-01-05T00:00:00.000Z",
      runtime: 45,
    },
    upcomingEpisode: null,
    watchedCount: 4,
    airedCount: 10,
    lastActivityAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

type Responder = (method: string, url: string) => { status: number; body?: unknown } | Error;

function mockFetch(responder: Responder) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const result = responder(init?.method ?? "GET", String(input));
    if (result instanceof Error) {
      throw result;
    }
    return new Response(result.body === undefined ? null : JSON.stringify(result.body), {
      status: result.status,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function cards() {
  return within(screen.getByRole("list")).getAllByRole("listitem");
}

describe("ContinueWatching", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt je Serie Name, nächste Episode, Fortschritt und einen Button «Gesehen»", () => {
    render(<ContinueWatching initialItems={[item(1)]} />);

    expect(screen.getByRole("heading", { level: 2, name: "Weiterschauen" })).toBeInTheDocument();
    const card = within(cards()[0]!);
    expect(card.getByRole("link", { name: "Serie 1" })).toHaveAttribute("href", "/titles/tv-1");
    expect(card.getByText("S2 · E5")).toBeInTheDocument();
    expect(card.getByText("Der Plan")).toBeInTheDocument();
    expect(card.getByText("Staffel 2, Episode 5:")).toHaveClass("visually-hidden");
    expect(
      card.getByRole("progressbar", { name: "Episodenfortschritt von Serie 1" }),
    ).toHaveAttribute("aria-valuenow", "4");
    expect(
      card.getByRole("button", { name: "Gesehen: Serie 1, Staffel 2, Episode 5" }),
    ).toHaveTextContent("Gesehen");
  });

  it("zeigt ohne ausgestrahlte Episode den Termin der nächsten, ohne Button", () => {
    render(
      <ContinueWatching
        initialItems={[
          item(1, {
            nextEpisode: null,
            upcomingEpisode: {
              id: "ep-x",
              seasonNumber: 3,
              episodeNumber: 1,
              name: "Neu",
              airDate: "2026-12-24T00:00:00.000Z",
              runtime: null,
            },
          }),
        ]}
      />,
    );

    const card = within(cards()[0]!);
    expect(card.getByText("Neue Episode S3 · E1 am 24. Dezember 2026")).toBeInTheDocument();
    expect(card.queryByRole("button", { name: /Gesehen/ })).not.toBeInTheDocument();
  });

  it("markiert die Episode als gesehen und lädt die Liste neu", async () => {
    const after = item(1, {
      nextEpisode: { ...item(1).nextEpisode!, id: "ep-1-6", episodeNumber: 6, name: "Danach" },
      watchedCount: 5,
    });
    const fetchMock = mockFetch((method) =>
      method === "PUT" ? { status: 204 } : { status: 200, body: { items: [after] } },
    );
    render(<ContinueWatching initialItems={[item(1)]} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Gesehen: Serie 1/ }));
    });

    expect(fetchMock.mock.calls.map(([url, init]) => [init?.method, String(url)])).toEqual([
      ["PUT", "/api/me/progress/episodes/ep-1-5"],
      ["GET", "/api/me/progress/up-next"],
    ]);
    expect(screen.getByText("Danach")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Serie 1: Staffel 2, Episode 5 als gesehen markiert.",
    );
    expect(screen.getByRole("button", { name: /Gesehen: Serie 1/ })).toBeEnabled();
  });

  it("zeigt eine Meldung, wenn das Speichern fehlschlägt, und behält die Episode", async () => {
    mockFetch(() => ({ status: 500 }));
    render(<ContinueWatching initialItems={[item(1)]} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Gesehen: Serie 1/ }));
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Der Fortschritt konnte nicht gespeichert werden.",
    );
    expect(screen.getByText("Der Plan")).toBeInTheDocument();
  });

  it("blendet die Serie aus, wenn das Neuladen fehlschlägt", async () => {
    mockFetch((method) => (method === "PUT" ? { status: 204 } : new TypeError("offline")));
    render(<ContinueWatching initialItems={[item(1), item(2)]} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Gesehen: Serie 1/ }));
    });

    expect(screen.queryByRole("link", { name: "Serie 1" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Serie 2" })).toBeInTheDocument();
  });

  it("meldet, wenn nach dem Markieren keine Serie mehr offen ist", async () => {
    mockFetch((method) =>
      method === "PUT" ? { status: 204 } : { status: 200, body: { items: [] } },
    );
    render(<ContinueWatching initialItems={[item(1)]} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Gesehen: Serie 1/ }));
    });

    expect(
      screen.getByText("Du bist bei allen Serien auf dem aktuellen Stand."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("hebt «Schaue ich gerade» hervor und legt eine andere Serie per Stern fest", async () => {
    const fetchMock = mockFetch((method) =>
      method === "PUT"
        ? { status: 200, body: { nowWatching: null } }
        : {
            status: 200,
            body: { items: [item(2, { isNowWatching: true }), item(1)] },
          },
    );
    render(<ContinueWatching initialItems={[item(1, { isNowWatching: true }), item(2)]} />);

    expect(within(cards()[0]!).getByText("Schaue ich gerade")).toBeInTheDocument();
    const star = screen.getByRole("button", {
      name: "Serie 2 als «Schaue ich gerade» festlegen",
    });
    expect(star).toHaveAttribute("aria-pressed", "false");

    await act(async () => {
      fireEvent.click(star);
    });

    expect(
      fetchMock.mock.calls.map(([url, init]) => [init?.method, String(url), init?.body]),
    ).toEqual([
      ["PUT", "/api/me/now-watching", JSON.stringify({ titleId: "tv-2" })],
      ["GET", "/api/me/progress/up-next", undefined],
    ]);
    const first = within(cards()[0]!);
    expect(first.getByRole("link", { name: "Serie 2" })).toBeInTheDocument();
    expect(first.getByText("Schaue ich gerade")).toBeInTheDocument();
    expect(
      first.getByRole("button", { name: "Serie 2 als «Schaue ich gerade» festlegen" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("hebt die Auswahl per Stern wieder auf", async () => {
    const fetchMock = mockFetch((method) =>
      method === "DELETE" ? { status: 204 } : { status: 200, body: { items: [item(1)] } },
    );
    render(<ContinueWatching initialItems={[item(1, { isNowWatching: true })]} />);

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Serie 1 als «Schaue ich gerade» festlegen" }),
      );
    });

    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("DELETE");
    expect(screen.queryByText("Schaue ich gerade")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Auswahl «Schaue ich gerade» entfernt.");
  });
});
