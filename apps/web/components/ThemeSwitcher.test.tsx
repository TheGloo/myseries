import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ThemeSwitcher } from "./ThemeSwitcher";

function clearThemeCookie() {
  document.cookie = "theme=; Path=/; Max-Age=0";
}

describe("ThemeSwitcher", () => {
  beforeEach(() => {
    clearThemeCookie();
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearThemeCookie();
  });

  it("rendert eine beschriftete Radiogruppe mit dem Server-Thema als aktiver Option", () => {
    render(<ThemeSwitcher initialTheme="toxic" />);

    const group = screen.getByRole("radiogroup", { name: "Farbthema" });
    expect(group).toBeInTheDocument();
    const bordeaux = screen.getByRole("radio", { name: "Bordeaux" });
    const toxic = screen.getByRole("radio", { name: "Toxic" });
    expect(toxic).toHaveAttribute("aria-checked", "true");
    expect(bordeaux).toHaveAttribute("aria-checked", "false");
    // Nur die aktive Option ist per Tab erreichbar (Roving Tabindex).
    expect(toxic).toHaveAttribute("tabindex", "0");
    expect(bordeaux).toHaveAttribute("tabindex", "-1");
  });

  it("zeigt je Thema Name und Beschreibung, die aktive Option sichtbar als «Aktiv»", () => {
    render(<ThemeSwitcher initialTheme="bordeaux" />);

    const bordeaux = screen.getByRole("radio", { name: "Bordeaux" });
    const toxic = screen.getByRole("radio", { name: "Toxic" });
    expect(bordeaux).toHaveAccessibleDescription("Weinrot und Rosé mit Gold-Akzent");
    expect(toxic).toHaveAccessibleDescription("Violett mit Neongrün-Akzent");
    expect(bordeaux).toHaveTextContent("Aktiv");
    expect(toxic).not.toHaveTextContent("Aktiv");

    fireEvent.click(toxic);

    expect(toxic).toHaveTextContent("Aktiv");
    expect(bordeaux).not.toHaveTextContent("Aktiv");
  });

  it("setzt per Klick dataset.theme, Cookie und aria-checked", () => {
    const cookieSetter = vi.spyOn(Document.prototype, "cookie", "set");
    render(<ThemeSwitcher initialTheme="bordeaux" />);

    fireEvent.click(screen.getByRole("radio", { name: "Toxic" }));

    expect(document.documentElement.dataset.theme).toBe("toxic");
    expect(cookieSetter).toHaveBeenCalledWith(
      "theme=toxic; Path=/; Max-Age=31536000; SameSite=Lax",
    );
    expect(screen.getByRole("radio", { name: "Toxic" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Bordeaux" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("speichert die Wahl tatsächlich im Cookie", () => {
    render(<ThemeSwitcher initialTheme="bordeaux" />);

    fireEvent.click(screen.getByRole("radio", { name: "Toxic" }));

    expect(document.cookie).toContain("theme=toxic");
  });

  it("wechselt per Pfeiltaste das Thema, setzt Cookie und verschiebt den Fokus", () => {
    const cookieSetter = vi.spyOn(Document.prototype, "cookie", "set");
    render(<ThemeSwitcher initialTheme="bordeaux" />);
    const bordeaux = screen.getByRole("radio", { name: "Bordeaux" });
    const toxic = screen.getByRole("radio", { name: "Toxic" });
    bordeaux.focus();

    fireEvent.keyDown(bordeaux, { key: "ArrowRight" });

    expect(document.documentElement.dataset.theme).toBe("toxic");
    expect(cookieSetter).toHaveBeenLastCalledWith(
      "theme=toxic; Path=/; Max-Age=31536000; SameSite=Lax",
    );
    expect(toxic).toHaveAttribute("aria-checked", "true");
    expect(toxic).toHaveFocus();

    // Am Ende wieder zum Anfang.
    fireEvent.keyDown(toxic, { key: "ArrowDown" });
    expect(document.documentElement.dataset.theme).toBe("bordeaux");
    expect(bordeaux).toHaveFocus();

    fireEvent.keyDown(bordeaux, { key: "ArrowLeft" });
    expect(document.documentElement.dataset.theme).toBe("toxic");

    fireEvent.keyDown(toxic, { key: "Home" });
    expect(document.documentElement.dataset.theme).toBe("bordeaux");
    expect(cookieSetter).toHaveBeenLastCalledWith(
      "theme=bordeaux; Path=/; Max-Age=31536000; SameSite=Lax",
    );
  });

  it("ignoriert andere Tasten", () => {
    render(<ThemeSwitcher initialTheme="bordeaux" />);

    fireEvent.keyDown(screen.getByRole("radio", { name: "Bordeaux" }), { key: "a" });

    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("setzt bei https zusätzlich Secure", () => {
    const cookieSetter = vi.spyOn(Document.prototype, "cookie", "set").mockImplementation(() => {});
    vi.stubGlobal("location", { ...window.location, protocol: "https:" });
    render(<ThemeSwitcher initialTheme="toxic" />);

    fireEvent.click(screen.getByRole("radio", { name: "Bordeaux" }));

    expect(cookieSetter).toHaveBeenCalledWith(
      "theme=bordeaux; Path=/; Max-Age=31536000; SameSite=Lax; Secure",
    );
    vi.unstubAllGlobals();
  });
});
