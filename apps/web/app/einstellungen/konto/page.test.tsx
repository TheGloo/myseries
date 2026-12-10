import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { routerMock } from "@/test/auth-mock";

import AccountSettingsPage, { metadata } from "./page";

vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));

describe("Einstellungen › Konto", () => {
  it("bietet den Datenexport als Download an", () => {
    render(<AccountSettingsPage />);

    expect(screen.getByRole("heading", { level: 1, name: "Konto" })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Daten herunterladen" });
    expect(link).toHaveAttribute("href", "/api/me/export");
    expect(link).toHaveAttribute("download");
  });

  it("zeigt das Löschformular im Abschnitt «Konto löschen»", () => {
    render(<AccountSettingsPage />);

    expect(screen.getByRole("region", { name: "Konto löschen" })).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Konto löschen" })).toBeInTheDocument();
    expect(metadata.title).toBe("Konto – MySeries");
  });
});
