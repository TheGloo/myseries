import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { WatchProviders as WatchProvidersData } from "@/lib/watch-providers";

import { WatchProviders } from "./WatchProviders";

const providers: WatchProvidersData = {
  region: "CH",
  link: "https://www.themoviedb.org/tv/1399/watch?locale=CH",
  flatrate: [
    { id: 8, name: "Netflix", logoPath: "/n.jpg" },
    { id: 2, name: "Sky Show", logoPath: null },
  ],
  free: [],
  ads: [],
  rent: [],
  buy: [{ id: 3, name: "Apple TV", logoPath: "/a.jpg" }],
};

describe("WatchProviders", () => {
  it("zeigt die Angebote je Art mit Name und Logo", () => {
    render(<WatchProviders providers={providers} />);

    const section = screen.getByRole("region", { name: "Wo schauen?" });
    const abo = within(section).getByRole("list", { name: "Im Abo" });
    expect(
      within(abo)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Netflix", "SSky Show"]);
    expect(within(section).getByRole("list", { name: "Kaufen" })).toHaveTextContent("Apple TV");
    expect(within(section).queryByRole("list", { name: "Leihen" })).not.toBeInTheDocument();
    const logo = abo.querySelector("img");
    expect(logo).toHaveAttribute("alt", "");
    expect(decodeURIComponent(logo?.getAttribute("src") ?? "")).toContain("/t/p/w92/n.jpg");
  });

  it("weist JustWatch als Quelle aus und verlinkt die Angebote", () => {
    render(<WatchProviders providers={providers} />);

    expect(screen.getByText(/Angebote in der Schweiz, Daten von/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /JustWatch/ })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
    expect(screen.getByRole("link", { name: /Zu den Angeboten/ })).toHaveAttribute(
      "href",
      providers.link,
    );
  });

  it("sagt, wenn es keine Angebote gibt", () => {
    render(<WatchProviders providers={{ ...providers, link: null, flatrate: [], buy: [] }} />);

    expect(screen.getByText(/In der Schweiz sind gerade keine/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Zu den Angeboten/ })).not.toBeInTheDocument();
  });
});
