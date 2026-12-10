import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FAVORITE_FILTER_THRESHOLD, FavoriteSeriesPicker } from "./FavoriteSeriesPicker";

type Responder = (method: string) => { status: number; body?: unknown };

function mockFetch(responder: Responder) {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const result = responder(init?.method ?? "GET");
    return new Response(result.body === undefined ? null : JSON.stringify(result.body), {
      status: result.status,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const candidates = [
  { id: "tv-1396", name: "Breaking Bad", posterPath: "/bb.jpg", score: 10 },
  { id: "tv-2", name: "Bluey", posterPath: null, score: null },
];

async function renderPicker() {
  await act(async () => {
    render(<FavoriteSeriesPicker />);
  });
}

describe("FavoriteSeriesPicker", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt Serien mit Bewertung und speichert die Wahl sofort", async () => {
    const fetchMock = mockFetch((method) =>
      method === "GET"
        ? { status: 200, body: { favorite: null, candidates } }
        : { status: 200, body: { favorite: null } },
    );
    await renderPicker();

    expect(screen.getByRole("radio", { name: /Keine Angabe/ })).toBeChecked();
    expect(
      screen.getByRole("radio", { name: "Breaking Bad, 10 von 10 Punkten" }),
    ).not.toBeChecked();

    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: /Breaking Bad/ }));
    });

    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/me/favorite-series",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ titleId: "tv-1396" }) }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("Breaking Bad ist deine Lieblingsserie.");
  });

  it("entfernt die Lieblingsserie und setzt sie bei Fehlern zurück", async () => {
    mockFetch((method) =>
      method === "GET"
        ? {
            status: 200,
            body: {
              favorite: { ...candidates[0], backdropPath: null, genres: [], year: 2008 },
              candidates,
            },
          }
        : { status: 500 },
    );
    await renderPicker();
    expect(screen.getByRole("radio", { name: /Breaking Bad/ })).toBeChecked();

    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: /Keine Angabe/ }));
    });

    expect(screen.getByRole("radio", { name: /Breaking Bad/ })).toBeChecked();
    expect(screen.getByRole("alert")).toHaveTextContent("konnte nicht gespeichert werden");
  });

  it("filtert lange Listen nach Name", async () => {
    const many = Array.from({ length: FAVORITE_FILTER_THRESHOLD + 1 }, (_, i) => ({
      id: `tv-${i + 1}`,
      name: i === 0 ? "Severance" : `Serie ${i + 1}`,
      posterPath: null,
      score: null,
    }));
    mockFetch(() => ({ status: 200, body: { favorite: null, candidates: many } }));
    await renderPicker();

    fireEvent.change(screen.getByLabelText("Serien filtern"), { target: { value: "sever" } });

    expect(screen.getByRole("radio", { name: "Severance" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Serie 2" })).not.toBeInTheDocument();
  });

  it("erklärt den leeren Zustand", async () => {
    mockFetch(() => ({ status: 200, body: { favorite: null, candidates: [] } }));
    await renderPicker();
    expect(screen.getByText(/Füge eine Serie zu einer Watchlist hinzu/)).toBeInTheDocument();
  });
});
