import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NowWatchingPicker } from "./NowWatchingPicker";

type Responder = (method: string, url: string) => { status: number; body?: unknown };

function mockFetch(responder: Responder) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const result = responder(init?.method ?? "GET", String(input));
    return new Response(result.body === undefined ? null : JSON.stringify(result.body), {
      status: result.status,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const candidates = [
  { id: "tv-1", name: "Severance", posterPath: "/s.jpg" },
  { id: "tv-2", name: "The Bear", posterPath: null },
];

async function renderPicker() {
  await act(async () => {
    render(<NowWatchingPicker />);
  });
}

describe("NowWatchingPicker", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt die Serien als Auswahl mit der aktuellen Wahl", async () => {
    mockFetch(() => ({
      status: 200,
      body: {
        nowWatching: {
          title: { id: "tv-2", name: "The Bear", posterPath: null, backdropPath: null },
          nextEpisode: null,
          upcomingEpisode: null,
          watchedCount: 3,
          airedCount: 10,
          since: "2026-12-10T10:00:00.000Z",
        },
        candidates,
      },
    }));
    await renderPicker();

    expect(screen.getByRole("radio", { name: "Severance" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "The Bear" })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Keine Angabe/ })).not.toBeChecked();
  });

  it("speichert eine neue Wahl sofort und meldet sie", async () => {
    const fetchMock = mockFetch((method) =>
      method === "GET"
        ? { status: 200, body: { nowWatching: null, candidates } }
        : { status: 200, body: { nowWatching: null } },
    );
    await renderPicker();
    expect(screen.getByRole("radio", { name: /Keine Angabe/ })).toBeChecked();

    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "Severance" }));
    });

    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/me/now-watching",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ titleId: "tv-1" }) }),
    );
    expect(screen.getByRole("radio", { name: "Severance" })).toBeChecked();
    expect(screen.getByRole("status")).toHaveTextContent("Du schaust gerade Severance.");
  });

  it("setzt die Wahl bei einem Fehler zurück", async () => {
    mockFetch((method) =>
      method === "GET" ? { status: 200, body: { nowWatching: null, candidates } } : { status: 404 },
    );
    await renderPicker();

    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "Severance" }));
    });

    expect(screen.getByRole("radio", { name: /Keine Angabe/ })).toBeChecked();
    expect(screen.getByRole("alert")).toHaveTextContent("in keiner deiner Watchlists");
  });

  it("erklärt, wie man Serien wählbar macht, wenn noch keine begonnen ist", async () => {
    mockFetch(() => ({ status: 200, body: { nowWatching: null, candidates: [] } }));
    await renderPicker();

    expect(screen.getByText(/Sobald du eine Serie auf «Läuft» setzt/)).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });
});
