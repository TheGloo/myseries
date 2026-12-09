import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

describe("SiteFooter", () => {
  it("zeigt die TMDB-Attribution mit Logo und Link auf themoviedb.org", () => {
    render(<SiteFooter />);

    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveTextContent(
      "This product uses the TMDB API but is not endorsed or certified by TMDB.",
    );
    expect(screen.getByRole("img", { name: "The Movie Database (TMDB)" })).toHaveAttribute(
      "src",
      "/tmdb-logo.svg",
    );
    expect(screen.getByRole("link", { name: "themoviedb.org" })).toHaveAttribute(
      "href",
      "https://www.themoviedb.org/",
    );
  });
});

describe("SiteHeader", () => {
  it("verlinkt die Suche in der Navigation", () => {
    render(<SiteHeader />);

    expect(screen.getByRole("link", { name: "Suche" })).toHaveAttribute("href", "/search");
  });
});
