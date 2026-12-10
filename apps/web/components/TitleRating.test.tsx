import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TitleRating } from "./TitleRating";

type Route = { status?: number; body?: unknown };

function mockFetch(handler: (method: string, url: string, body: unknown) => Route) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const route = handler(
      init?.method ?? "GET",
      String(input),
      init?.body ? JSON.parse(String(init.body)) : undefined,
    );
    return new Response(route.body === undefined ? null : JSON.stringify(route.body), {
      status: route.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function renderIt() {
  await act(async () => {
    render(<TitleRating titlePublicId="movie-603" name="Matrix" />);
  });
}

describe("TitleRating", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt nichts, solange der Titel nicht gesehen ist", async () => {
    mockFetch(() => ({ body: { rating: null, canRate: false } }));
    await renderIt();
    expect(screen.queryByRole("heading", { name: "Deine Bewertung" })).not.toBeInTheDocument();
  });

  it("speichert die gewählten Sterne", async () => {
    const fetchMock = mockFetch((method) =>
      method === "PUT"
        ? { body: { rating: { score: 8, ratedAt: "2026-12-10T10:00:00.000Z" } } }
        : { body: { rating: null, canRate: true } },
    );
    await renderIt();
    expect(screen.getByText("Noch nicht bewertet")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "8 von 10 Punkten" }));
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/titles/movie-603/rating",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ score: 8 }) }),
    );
    expect(screen.getByText("Sehr gut", { exact: false })).toHaveTextContent("8/10 Sehr gut");
    expect(screen.getByRole("button", { name: "8 von 10 Punkten (entfernen)" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("setzt bei einem Fehler zurück und zeigt eine Meldung", async () => {
    mockFetch((method) =>
      method === "PUT"
        ? { status: 409, body: { error: { code: "NOT_WATCHED" } } }
        : { body: { rating: { score: 2, ratedAt: "" }, canRate: true } },
    );
    await renderIt();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "10 von 10 Punkten" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Bewerten kannst du nur");
    expect(
      screen.getByRole("button", { name: "2 von 10 Punkten (entfernen)" }),
    ).toBeInTheDocument();
  });
});
