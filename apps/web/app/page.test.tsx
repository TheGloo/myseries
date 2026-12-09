import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { userFixture } from "@/test/auth-mock";

import HomePage from "./page";

const getCurrentUser = vi.fn();

vi.mock("@/lib/session", () => ({ getCurrentUser: () => getCurrentUser() }));

async function renderHome() {
  render(await HomePage());
}

describe("HomePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentUser.mockResolvedValue(null);
  });

  it("zeigt den Titel MySeries", async () => {
    await renderHome();

    expect(screen.getByRole("heading", { level: 1, name: "MySeries" })).toBeInTheDocument();
  });

  it("zeigt eine kurze Beschreibung", async () => {
    await renderHome();

    expect(screen.getByText(/Watchlists für Filme und Serien/)).toBeInTheDocument();
  });

  it("zeigt im Hero ein Suchfeld, das auf die Suche abschickt", async () => {
    await renderHome();

    const form = screen.getByRole("search");
    expect(form).toHaveAttribute("action", "/search");
    expect(form).toHaveAttribute("method", "get");
    expect(within(form).getByRole("searchbox", { name: "Film oder Serie suchen" })).toHaveAttribute(
      "name",
      "q",
    );
    expect(within(form).getByRole("button", { name: "Suchen" })).toBeInTheDocument();
  });

  it("zeigt ohne Login keine Links zu Watchlists und Freunden", async () => {
    await renderHome();

    expect(screen.queryByRole("navigation", { name: "Schnellzugriff" })).not.toBeInTheDocument();
  });

  it("verlinkt eingeloggte Nutzer auf Watchlists und Freunde", async () => {
    getCurrentUser.mockResolvedValue(userFixture);
    await renderHome();

    const nav = within(screen.getByRole("navigation", { name: "Schnellzugriff" }));
    expect(nav.getByRole("link", { name: /Meine Watchlists/ })).toHaveAttribute(
      "href",
      "/watchlists",
    );
    expect(nav.getByRole("link", { name: /^Freunde/ })).toHaveAttribute("href", "/freunde");
  });
});
