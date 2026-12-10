import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UpcomingResult } from "@/lib/upcoming";

import UpcomingPage from "./page";

const getUpcoming = vi.fn();

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
vi.mock("@/lib/upcoming-server", () => ({ getUpcoming: () => getUpcoming() }));

const result: UpcomingResult = {
  from: "2026-12-10",
  until: "2027-12-09",
  entries: [
    {
      date: "2026-12-10",
      kind: "episodes",
      title: { id: "tv-1", type: "tv", name: "Dark", posterPath: "/dark.jpg" },
      seasonNumber: 2,
      episodes: [{ episodeNumber: 5, name: "Der Plan" }],
    },
    {
      date: "2026-12-11",
      kind: "theatrical",
      title: { id: "movie-2", type: "movie", name: "Dune", posterPath: null },
      seasonNumber: null,
      episodes: [],
    },
    {
      date: "2027-01-08",
      kind: "episodes",
      title: { id: "tv-3", type: "tv", name: "Severance", posterPath: null },
      seasonNumber: 3,
      episodes: [1, 2, 3].map((n) => ({ episodeNumber: n, name: `E${n}` })),
    },
  ],
};

describe("Demnächst-Seite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("gruppiert die Termine nach Monat mit Datum, Typ und Beschreibung", async () => {
    getUpcoming.mockResolvedValue(result);
    render(await UpcomingPage());

    expect(screen.getByRole("heading", { level: 1, name: "Demnächst" })).toBeInTheDocument();
    expect(screen.getByText(/bis 9. Dezember 2027/)).toBeInTheDocument();

    const december = within(screen.getByRole("region", { name: "Dezember 2026" }));
    const items = december.getAllByRole("listitem");
    expect(items).toHaveLength(2);

    const first = within(items[0]!);
    expect(first.getByRole("link", { name: "Dark" })).toHaveAttribute("href", "/titles/tv-1");
    expect(first.getByText("Serie")).toHaveClass("badge", "badge-primary");
    expect(first.getByText("Heute")).toBeInTheDocument();
    expect(first.getByText("Staffel 2, Episode 5: Der Plan")).toBeInTheDocument();
    const time = items[0]!.querySelector("time");
    expect(time).toHaveAttribute("dateTime", "2026-12-10");
    expect(time).toHaveAttribute("aria-label", "Donnerstag, 10. Dezember 2026");

    const second = within(items[1]!);
    expect(second.getByText("Film")).toHaveClass("badge", "badge-accent");
    expect(second.getByText("Morgen")).toBeInTheDocument();
    expect(second.getByText("Kinostart")).toBeInTheDocument();

    const january = within(screen.getByRole("region", { name: "Januar 2027" }));
    expect(january.getByText("Staffel 3, Episoden 1–3 (3 Episoden)")).toBeInTheDocument();
    expect(january.queryByText("Heute")).not.toBeInTheDocument();
  });

  it("zeigt einen Leerzustand mit Link zur Suche", async () => {
    getUpcoming.mockResolvedValue({ ...result, entries: [] });
    render(await UpcomingPage());

    expect(screen.getByText("Keine angekündigten Termine.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Titel suchen" })).toHaveAttribute("href", "/#suche");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("zeigt einen Fehler, wenn die API nicht erreichbar ist", async () => {
    getUpcoming.mockResolvedValue(undefined);
    render(await UpcomingPage());

    expect(screen.getByRole("alert")).toHaveTextContent("Die Termine konnten nicht geladen werden");
  });

  it("leitet bei ungültiger Session zum Login um", async () => {
    getUpcoming.mockResolvedValue(null);

    await expect(UpcomingPage()).rejects.toThrow("NEXT_REDIRECT:/login?next=%2Fdemnaechst");
  });
});
