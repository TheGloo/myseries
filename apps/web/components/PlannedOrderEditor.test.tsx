import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { moveItem, sortWatchlistItems } from "@/lib/watchlists";
import { defaultList, itemFixture, mockWatchlistApi, requestsOf } from "@/test/watchlist-mock";

import { WatchlistDetail } from "./WatchlistDetail";

const planned = [
  itemFixture("p1", "PLANNED", { name: "Alpha", tmdbId: 1 }),
  itemFixture("p2", "PLANNED", { name: "Beta", tmdbId: 2 }),
  itemFixture("p3", "PLANNED", { name: "Gamma", tmdbId: 3 }),
];
const watching = itemFixture("w1", "WATCHING", { name: "Delta", tmdbId: 4 });

function renderDetail() {
  render(
    <WatchlistDetail
      watchlist={defaultList}
      items={[...planned, watching]}
      lists={[defaultList]}
      filter="all"
    />,
  );
}

function rowNames(): string[] {
  const list = screen.getByRole("list", { name: "Reihenfolge von «Geplant»" });
  return within(list)
    .getAllByRole("listitem")
    .map((row) => row.querySelector("span[class*='name']")?.textContent ?? "");
}

describe("sortWatchlistItems / moveItem", () => {
  it("sortiert nach Position, dann neueste zuerst", () => {
    const items = [
      { id: "a", addedAt: "2026-12-01", position: null },
      { id: "b", addedAt: "2026-12-03", position: null },
      { id: "c", addedAt: "2026-12-02", position: 1 },
      { id: "d", addedAt: "2026-12-04", position: 0 },
    ];
    expect(sortWatchlistItems(items).map((item) => item.id)).toEqual(["d", "c", "b", "a"]);
  });

  it("verschiebt einen Eintrag", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b"], 0, 5)).toEqual(["a", "b"]);
  });
});

describe("Reihenfolge von «Geplant»", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt «Reihenfolge» nur bei Geplant und speichert Pfeil-Änderungen", async () => {
    const fetchMock = mockWatchlistApi(() => ({ body: { items: [] } }));
    renderDetail();

    const buttons = screen.getAllByRole("button", { name: /Reihenfolge/ });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]!);
    expect(rowNames()).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(screen.getByRole("button", { name: "«Alpha» nach oben" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "«Alpha» nach unten" }));
    expect(rowNames()).toEqual(["Beta", "Alpha", "Gamma"]);
    await waitFor(() => expect(screen.getByText("Gespeichert.")).toBeInTheDocument());
    expect(requestsOf(fetchMock)).toEqual([
      {
        method: "PUT",
        url: "/api/watchlists/wl-default/planned-order",
        body: { itemIds: ["p2", "p1", "p3"] },
      },
    ]);

    // Pfeiltaste auf dem Griff.
    fireEvent.keyDown(screen.getByRole("button", { name: /«Gamma» verschieben/ }), {
      key: "ArrowUp",
    });
    expect(rowNames()).toEqual(["Beta", "Gamma", "Alpha"]);

    fireEvent.click(screen.getByRole("button", { name: "Fertig" }));
    const group = screen.getByRole("list", { name: "Geplant" });
    expect(
      within(group)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([
      expect.stringContaining("Beta"),
      expect.stringContaining("Gamma"),
      expect.stringContaining("Alpha"),
    ]);
  });

  it("stellt die alte Reihenfolge wieder her, wenn das Speichern scheitert", async () => {
    mockWatchlistApi(() => ({
      status: 409,
      body: { error: { code: "PLANNED_ORDER_OUTDATED", message: "x" } },
    }));
    renderDetail();
    fireEvent.click(screen.getByRole("button", { name: /Reihenfolge/ }));
    fireEvent.click(screen.getByRole("button", { name: "«Gamma» nach oben" }));
    expect(rowNames()).toEqual(["Alpha", "Gamma", "Beta"]);

    expect(await screen.findByRole("alert")).toHaveTextContent("inzwischen geändert");
    expect(rowNames()).toEqual(["Alpha", "Beta", "Gamma"]);
  });
});
