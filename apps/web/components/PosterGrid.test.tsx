import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PosterGrid, type PosterGridItem, titleInitials } from "./PosterGrid";

const withPoster: PosterGridItem = {
  id: "tt-1",
  href: "/titles/tt-1",
  title: "Breaking Bad",
  posterUrl: "https://image.tmdb.org/t/p/w342/abc.jpg",
  subtitle: "2008",
  badge: <span>Neu</span>,
};
const withoutPoster: PosterGridItem = {
  id: "tt-2",
  href: "/titles/tt-2",
  title: "Dark",
  posterUrl: null,
};

describe("PosterGrid", () => {
  it("rendert eine beschriftete Liste mit Links und Titeln", () => {
    render(<PosterGrid items={[withPoster, withoutPoster]} ariaLabel="Beliebte Titel" />);

    const list = screen.getByRole("list", { name: "Beliebte Titel" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);

    const [first, second] = within(list).getAllByRole("link");
    if (!first || !second) throw new Error("Links fehlen");
    expect(first).toHaveAttribute("href", "/titles/tt-1");
    expect(second).toHaveAttribute("href", "/titles/tt-2");
    expect(within(first).getByText("Breaking Bad")).toBeInTheDocument();
    expect(within(first).getByText("2008")).toBeInTheDocument();
    expect(within(first).getByText("Neu")).toBeInTheDocument();
    expect(within(second).getByText("Dark")).toBeInTheDocument();
  });

  it("setzt beim Poster den Titel als alt-Text und lädt es lazy", () => {
    render(<PosterGrid items={[withPoster, withoutPoster]} />);

    const image = screen.getByRole("img", { name: "Breaking Bad" });
    expect(image).toHaveAttribute("alt", "Breaking Bad");
    expect(image).toHaveAttribute("loading", "lazy");
    expect(image.getAttribute("src")).toContain("image.tmdb.org");
  });

  it("zeigt ohne posterUrl einen Platzhalter mit Initialen statt eines Bildes", () => {
    render(<PosterGrid items={[withoutPoster]} />);

    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByTestId("poster-placeholder")).toHaveTextContent("D");
    expect(screen.getByRole("link")).toHaveTextContent("Dark");
  });

  it("rendert einen optionalen footer unterhalb und ausserhalb des Links", () => {
    render(
      <PosterGrid
        items={[{ ...withoutPoster, footer: <button type="button">Entfernen</button> }]}
      />,
    );

    const button = screen.getByRole("button", { name: "Entfernen" });
    expect(screen.getByRole("listitem")).toContainElement(button);
    expect(screen.getByRole("link")).not.toContainElement(button);
  });

  it("rendert eine leere Liste ohne Fehler", () => {
    render(<PosterGrid items={[]} ariaLabel="Leer" />);

    const list = screen.getByRole("list", { name: "Leer" });
    expect(within(list).queryAllByRole("listitem")).toHaveLength(0);
  });
});

describe("titleInitials", () => {
  it("nimmt die Anfangsbuchstaben der ersten zwei Wörter", () => {
    expect(titleInitials("Breaking Bad")).toBe("BB");
    expect(titleInitials("the last of us")).toBe("TL");
    expect(titleInitials("Ötzi")).toBe("Ö");
    expect(titleInitials("  ")).toBe("?");
  });
});
