import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import NotFound from "@/app/not-found";

import { AuthCard } from "./AuthCard";

describe("AuthCard", () => {
  it("rendert Schriftzug, Titel als h1, Inhalt und beschriftet die Karte", () => {
    render(
      <AuthCard title="Anmelden">
        <p>Inhalt</p>
      </AuthCard>,
    );

    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByText("MySeries")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Anmelden" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Anmelden" })).toHaveTextContent("Inhalt");
  });

  it("zeigt den Fusszeilen-Link nur, wenn er übergeben wird", () => {
    const { rerender } = render(<AuthCard title="Titel">x</AuthCard>);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();

    rerender(
      <AuthCard
        title="Titel"
        footer={{ text: "Noch kein Konto?", href: "/registrieren", label: "Registrieren" }}
      >
        x
      </AuthCard>,
    );
    expect(screen.getByRole("link", { name: "Registrieren" })).toHaveAttribute(
      "href",
      "/registrieren",
    );
    expect(screen.getByText(/Noch kein Konto\?/)).toBeInTheDocument();
  });
});

describe("404-Seite", () => {
  it("verlinkt zur Startseite und zur Suche", () => {
    render(<NotFound />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Seite nicht gefunden" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Zur Startseite" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Zur Suche" })).toHaveAttribute("href", "/search");
  });
});
