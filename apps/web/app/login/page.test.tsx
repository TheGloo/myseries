import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { routerMock } from "@/test/auth-mock";

import LoginPage from "./page";

vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));

async function renderPage(params: Record<string, string>) {
  render(await LoginPage({ searchParams: Promise.resolve(params) }));
}

describe("Anmeldeseite", () => {
  it("zeigt ohne Parameter keine Meldung", async () => {
    await renderPage({});

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("bestätigt ein neues Passwort", async () => {
    await renderPage({ passwort: "neu" });

    expect(screen.getByRole("status")).toHaveTextContent("Dein Passwort wurde geändert.");
  });

  it("bestätigt das Löschen des Kontos", async () => {
    await renderPage({ konto: "geloescht" });

    expect(screen.getByRole("status")).toHaveTextContent(
      "Dein Konto und alle zugehörigen Daten wurden gelöscht.",
    );
  });
});
