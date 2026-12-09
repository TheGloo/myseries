import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import HomePage from "./page";

describe("HomePage", () => {
  it("zeigt den Titel MySeries", () => {
    render(<HomePage />);

    expect(screen.getByRole("heading", { level: 1, name: "MySeries" })).toBeInTheDocument();
  });

  it("zeigt eine kurze Beschreibung", () => {
    render(<HomePage />);

    expect(screen.getByText(/Watchlists für Filme und Serien/)).toBeInTheDocument();
  });

  it("verlinkt auf die Suche", () => {
    render(<HomePage />);

    expect(screen.getByRole("link", { name: "Filme und Serien suchen" })).toHaveAttribute(
      "href",
      "/search",
    );
  });
});
