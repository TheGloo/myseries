import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Pagination, pageNumbers } from "./Pagination";

describe("pageNumbers", () => {
  it("zeigt bei wenigen Seiten alle Nummern", () => {
    expect(pageNumbers(1, 3)).toEqual([1, 2, 3]);
    expect(pageNumbers(2, 4)).toEqual([1, 2, 3, 4]);
  });

  it("kürzt lange Listen mit Auslassungen rund um die aktuelle Seite", () => {
    expect(pageNumbers(1, 500)).toEqual([1, 2, null, 500]);
    expect(pageNumbers(10, 500)).toEqual([1, null, 9, 10, 11, null, 500]);
    expect(pageNumbers(500, 500)).toEqual([1, null, 499, 500]);
  });

  it("füllt eine Lücke von genau einer Seite mit der Nummer statt einer Auslassung", () => {
    expect(pageNumbers(4, 10)).toEqual([1, 2, 3, 4, 5, null, 10]);
  });
});

describe("Pagination", () => {
  it("rendert nichts bei nur einer Seite", () => {
    const { container } = render(<Pagination query="matrix" page={1} totalPages={1} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("hebt die aktuelle Seite mit aria-current hervor und lässt Weiter auf der letzten Seite weg", () => {
    render(<Pagination query="matrix" page={500} totalPages={500} />);

    const nav = within(screen.getByRole("navigation", { name: "Seiten" }));
    const current = nav.getByRole("link", { name: "Seite 500" });
    expect(current).toHaveAttribute("aria-current", "page");
    expect(current).toHaveClass("btn-primary");
    expect(nav.queryByRole("link", { name: "Weiter" })).not.toBeInTheDocument();
    expect(nav.getByRole("link", { name: "Zurück" })).toHaveAttribute(
      "href",
      "/search?q=matrix&page=499",
    );
  });
});
