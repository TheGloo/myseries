import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PublicUser } from "@/lib/auth";

import SharedWatchlistRoute from "./page";

const session = vi.hoisted(() => ({ user: null as PublicUser | null }));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
vi.mock("@/lib/session", () => ({ getCurrentUser: async () => session.user }));

async function renderRoute(username: string, id: string, status?: string | string[]) {
  render(
    await SharedWatchlistRoute({
      params: Promise.resolve({ username, id }),
      searchParams: Promise.resolve(status === undefined ? {} : { status }),
    }),
  );
}

/** Mockt `fetch` und liefert eine leere Liste; gibt den Mock für die Prüfung der URL zurück. */
function mockFetch() {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL) =>
      new Response(
        JSON.stringify({ watchlist: { id: "w1", name: "Krimis", itemCount: 0 }, items: [] }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("Route /u/[username]/watchlists/[id]", () => {
  afterEach(() => {
    session.user = null;
    vi.unstubAllGlobals();
  });

  it("reicht einen gültigen ?status= an die API weiter", async () => {
    const fetchMock = mockFetch();

    await renderRoute("bruno", "w1", "watching");

    expect(await screen.findByRole("heading", { level: 1, name: "Krimis" })).toBeInTheDocument();
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "/api/users/bruno/watchlists/w1?status=WATCHING",
    );
  });

  it("ignoriert einen ungültigen ?status= und lädt ungefiltert", async () => {
    const fetchMock = mockFetch();

    await renderRoute("bruno", "w1", "<script>");

    expect(await screen.findByRole("heading", { level: 1, name: "Krimis" })).toBeInTheDocument();
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("/api/users/bruno/watchlists/w1");
    expect(screen.getByRole("link", { name: "Alle" })).toHaveAttribute("aria-current", "page");
  });

  it("leitet den eingeloggten Besitzer auf die bearbeitbare Ansicht weiter", async () => {
    mockFetch();
    session.user = { username: "Bruno" } as PublicUser;

    await expect(renderRoute("bruno", "w1", "planned")).rejects.toThrow(
      "NEXT_REDIRECT:/watchlists/w1?status=planned",
    );
  });

  it("leitet andere eingeloggte User nicht weiter", async () => {
    const fetchMock = mockFetch();
    session.user = { username: "anna" } as PublicUser;

    await renderRoute("bruno", "w1");

    expect(await screen.findByRole("heading", { level: 1, name: "Krimis" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
