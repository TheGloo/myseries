import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SearchItem, SearchPage } from "@/lib/api";

import { SearchForm } from "./SearchForm";
import { SUGGEST_DEBOUNCE_MS } from "./SearchSuggestions";

function item(index: number, overrides: Partial<SearchItem> = {}): SearchItem {
  return {
    id: `movie-${600 + index}`,
    type: "movie",
    tmdbId: 600 + index,
    name: `Matrix ${index}`,
    posterPath: `/poster-${index}.jpg`,
    releaseDate: "1999-03-31",
    overview: null,
    ...overrides,
  };
}

function page(results: SearchItem[]): SearchPage {
  return { page: 1, totalPages: 1, results };
}

type Responder = (url: URL, signal: AbortSignal | undefined) => Promise<Response> | Response;

function mockFetch(responder: Responder) {
  // Wie das echte fetch: Fehler kommen als abgelehntes Promise, nie synchron.
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    responder(new URL(String(input), "http://localhost"), init?.signal ?? undefined),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function input() {
  return screen.getByRole("combobox", { name: "Film oder Serie suchen" });
}

async function type(value: string) {
  await act(async () => {
    fireEvent.change(input(), { target: { value } });
  });
}

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function options() {
  return within(screen.getByRole("listbox", { name: "Suchvorschläge" })).getAllByRole("option");
}

describe("SearchSuggestions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("fokussiert das Feld, wenn die Seite mit dem Anker #suche geöffnet wird", () => {
    window.history.replaceState(null, "", "/#suche");
    render(<SearchForm size="large" />);

    expect(screen.getByRole("search")).toHaveAttribute("id", "suche");
    expect(input()).toHaveFocus();
    window.history.replaceState(null, "", "/");
  });

  it("fokussiert das Feld ohne Anker nicht", () => {
    window.history.replaceState(null, "", "/");
    render(<SearchForm size="large" />);

    expect(input()).not.toHaveFocus();
  });

  it("rendert ein Combobox-Feld im GET-Formular mit name=q und ARIA-Attributen", () => {
    render(<SearchForm query="matrix" />);

    const form = screen.getByRole("search");
    expect(form).toHaveAttribute("action", "/");
    expect(form).toHaveAttribute("method", "get");
    const field = input();
    expect(field).toHaveAttribute("name", "q");
    expect(field).toHaveValue("matrix");
    expect(field).toHaveAttribute("aria-autocomplete", "list");
    expect(field).toHaveAttribute("aria-expanded", "false");
    const listboxId = field.getAttribute("aria-controls");
    expect(listboxId).toBeTruthy();
    expect(document.getElementById(listboxId ?? "")).toHaveAttribute("role", "listbox");
  });

  it("lädt bei vorbelegtem Begriff ohne Eingabe nichts", async () => {
    const fetchMock = mockFetch(() => json(page([item(1)])));
    render(<SearchForm query="matrix" />);

    await wait(1000);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sendet bei 0–1 (getrimmten) Zeichen keine Anfrage", async () => {
    const fetchMock = mockFetch(() => json(page([item(1)])));
    render(<SearchForm />);

    await type("m");
    await wait(1000);
    await type(" m ");
    await wait(1000);
    await type("");
    await wait(1000);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(input()).toHaveAttribute("aria-expanded", "false");
  });

  it("wartet 300 ms nach der letzten Eingabe und sendet nur eine Anfrage pro Pause", async () => {
    const fetchMock = mockFetch(() => json(page([item(1)])));
    render(<SearchForm />);

    await type("ma");
    await wait(100);
    await type("mat");
    await wait(100);
    await type("matr");
    await wait(SUGGEST_DEBOUNCE_MS - 1);
    expect(fetchMock).not.toHaveBeenCalled();

    await wait(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]), "http://localhost");
    expect(url.pathname).toBe("/api/titles/search");
    expect(url.searchParams.get("q")).toBe("matr");
  });

  it("zeigt höchstens 6 Treffer mit Titel, Jahr, Typ, Link und «Alle Ergebnisse»", async () => {
    const results = [
      item(1, { posterPath: null }),
      item(2, { id: "tv-1399", type: "tv", name: "Matrix Serie", releaseDate: "2011-04-17" }),
      ...[3, 4, 5, 6, 7, 8].map((index) => item(index)),
    ];
    mockFetch(() => json(page(results)));
    render(<SearchForm size="large" />);

    await type("matr");
    await wait(SUGGEST_DEBOUNCE_MS);

    expect(input()).toHaveAttribute("aria-expanded", "true");
    const all = options();
    expect(all).toHaveLength(7);
    expect(within(all[0]!).getByRole("link")).toHaveAttribute("href", "/titles/movie-601");
    expect(all[0]).toHaveTextContent("Matrix 1");
    expect(all[0]).toHaveTextContent("1999 · Film");
    expect(all[1]).toHaveTextContent("2011 · Serie");
    expect(within(all[1]!).getByRole("link")).toHaveAttribute("href", "/titles/tv-1399");
    expect(screen.queryByText("Matrix 7")).not.toBeInTheDocument();
    const img = all[2]!.querySelector("img");
    expect(img?.getAttribute("src")).toContain(encodeURIComponent("/t/p/w92/poster-3.jpg"));
    expect(all[6]).toHaveTextContent("Alle Ergebnisse für «matr» anzeigen");
    expect(within(all[6]!).getByRole("link")).toHaveAttribute("href", "/?q=matr");
  });

  it("zeigt «Keine Treffer» bei leerer Antwort", async () => {
    mockFetch(() => json(page([])));
    render(<SearchForm />);

    await type("xyzzy");
    await wait(SUGGEST_DEBOUNCE_MS);

    expect(screen.getByText("Keine Treffer")).toBeInTheDocument();
  });

  it("zeigt während des Ladens einen dezenten Hinweis", async () => {
    mockFetch(() => new Promise<Response>(() => {}));
    render(<SearchForm />);

    await type("matr");
    await wait(SUGGEST_DEBOUNCE_MS);

    expect(screen.getByText("Vorschau wird geladen …")).toBeInTheDocument();
  });

  it.each([
    ["Serverfehler", () => json({ message: "kaputt" }, 500)],
    ["Bad Gateway (502)", () => json({ error: { code: "BAD_GATEWAY", message: "TMDB" } }, 502)],
    [
      "Netzwerkfehler",
      () => {
        throw new TypeError("offline");
      },
    ],
  ])("zeigt bei %s einen Hinweis, Enter schickt weiterhin ab", async (_name, responder) => {
    mockFetch(responder);
    render(<SearchForm />);

    await type("matr");
    await wait(SUGGEST_DEBOUNCE_MS);

    expect(screen.getByText(/Vorschau gerade nicht verfügbar/)).toBeInTheDocument();
    expect(screen.queryByText(/Zu viele Suchanfragen/)).not.toBeInTheDocument();
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input().dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
  });

  it("zeigt bei 429 die Rate-Limit-Meldung statt «Keine Treffer» oder der allgemeinen Meldung", async () => {
    let limited = false;
    mockFetch(() =>
      limited
        ? new Response(
            JSON.stringify({ error: { code: "RATE_LIMITED", message: "Zu viele Anfragen." } }),
            {
              status: 429,
              headers: { "content-type": "application/json", "retry-after": "30" },
            },
          )
        : json(page([item(1)])),
    );
    render(<SearchForm />);

    await type("matr");
    await wait(SUGGEST_DEBOUNCE_MS);
    expect(options()).toHaveLength(2);

    limited = true;
    await type("matri");
    await wait(SUGGEST_DEBOUNCE_MS);

    expect(
      screen.getByText("Zu viele Suchanfragen. Bitte versuche es in etwa 30 Sekunden erneut."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Keine Treffer")).not.toBeInTheDocument();
    expect(screen.queryByText(/Vorschau gerade nicht verfügbar/)).not.toBeInTheDocument();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input().dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
  });

  it("erkennt das Rate-Limit auch ohne Retry-After und zeigt eine feste Formulierung", async () => {
    mockFetch(() => json({ message: "zu viele" }, 429));
    render(<SearchForm />);

    await type("matr");
    await wait(SUGGEST_DEBOUNCE_MS);

    expect(
      screen.getByText("Zu viele Suchanfragen. Bitte warte einen Moment und versuche es erneut."),
    ).toBeInTheDocument();
  });

  it("navigiert mit Pfeiltasten, setzt aria-activedescendant und öffnet den Vorschlag mit Enter", async () => {
    mockFetch(() => json(page([item(1), item(2)])));
    render(<SearchForm />);
    await type("matr");
    await wait(SUGGEST_DEBOUNCE_MS);

    const field = input();
    const all = options();
    expect(field).not.toHaveAttribute("aria-activedescendant");

    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(field).toHaveAttribute("aria-activedescendant", all[0]!.id);
    expect(all[0]).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(field).toHaveAttribute("aria-activedescendant", all[1]!.id);

    fireEvent.keyDown(field, { key: "ArrowUp" });
    fireEvent.keyDown(field, { key: "ArrowUp" });
    // Von oben nach unten umlaufen: letzter Eintrag ist «Alle Ergebnisse».
    expect(field).toHaveAttribute("aria-activedescendant", all[2]!.id);

    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(field).toHaveAttribute("aria-activedescendant", all[1]!.id);

    const link = within(all[1]!).getByRole("link");
    const clicked = vi.fn((event: Event) => event.preventDefault());
    link.addEventListener("click", clicked);

    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => {
      field.dispatchEvent(enter);
    });

    expect(enter.defaultPrevented).toBe(true);
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(link).toHaveAttribute("href", "/titles/movie-602");
    expect(field).toHaveAttribute("aria-expanded", "false");
  });

  it("lässt Enter ohne Auswahl das Formular normal absenden", async () => {
    mockFetch(() => json(page([item(1)])));
    render(<SearchForm />);
    await type("matr");
    await wait(SUGGEST_DEBOUNCE_MS);

    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input().dispatchEvent(enter);

    expect(enter.defaultPrevented).toBe(false);
  });

  it("schliesst die Vorschau mit Escape, ohne das Feld zu leeren", async () => {
    mockFetch(() => json(page([item(1)])));
    render(<SearchForm />);
    await type("matr");
    await wait(SUGGEST_DEBOUNCE_MS);
    expect(input()).toHaveAttribute("aria-expanded", "true");

    fireEvent.keyDown(input(), { key: "ArrowDown" });
    fireEvent.keyDown(input(), { key: "Escape" });

    expect(input()).toHaveAttribute("aria-expanded", "false");
    expect(input()).not.toHaveAttribute("aria-activedescendant");
    expect(input()).toHaveValue("matr");

    // Pfeil runter öffnet die Vorschau wieder.
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    expect(input()).toHaveAttribute("aria-expanded", "true");
  });

  it("schliesst die Vorschau bei Klick ausserhalb", async () => {
    mockFetch(() => json(page([item(1)])));
    render(
      <div>
        <SearchForm />
        <p>Anderer Inhalt</p>
      </div>,
    );
    await type("matr");
    await wait(SUGGEST_DEBOUNCE_MS);
    expect(input()).toHaveAttribute("aria-expanded", "true");

    fireEvent.mouseDown(screen.getByText("Anderer Inhalt"));

    expect(input()).toHaveAttribute("aria-expanded", "false");
  });

  it("bricht veraltete Anfragen ab; eine ältere Antwort überschreibt nie eine neuere", async () => {
    const pending: { q: string; signal?: AbortSignal; resolve: (response: Response) => void }[] =
      [];
    const fetchMock = mockFetch(
      (url, signal) =>
        new Promise<Response>((resolve) => {
          pending.push({ q: url.searchParams.get("q") ?? "", signal, resolve });
        }),
    );
    render(<SearchForm />);

    await type("mat");
    await wait(SUGGEST_DEBOUNCE_MS);
    await type("matrix");
    await wait(SUGGEST_DEBOUNCE_MS);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(pending[0]?.signal?.aborted).toBe(true);
    expect(pending[1]?.signal?.aborted).toBe(false);

    // Neuere Antwort zuerst, dann die alte: angezeigt bleibt die neuere.
    await act(async () => {
      pending[1]?.resolve(json(page([item(1, { name: "Neu" })])));
    });
    await act(async () => {
      pending[0]?.resolve(json(page([item(2, { name: "Alt" })])));
    });

    expect(screen.getByText("Neu")).toBeInTheDocument();
    expect(screen.queryByText("Alt")).not.toBeInTheDocument();
  });
});
