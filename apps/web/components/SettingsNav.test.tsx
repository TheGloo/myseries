import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsNav } from "./SettingsNav";

const pathname = vi.fn<() => string | null>();

vi.mock("next/navigation", () => ({
  usePathname: () => pathname(),
}));

function nav() {
  return screen.getByRole("navigation", { name: "Einstellungen" });
}

describe("SettingsNav", () => {
  beforeEach(() => {
    pathname.mockReset();
  });

  it("verlinkt die Routen in der Reihenfolge Profil, Benachrichtigungen, Privatsphäre, Darstellung, Konto", () => {
    pathname.mockReturnValue("/profil");
    render(<SettingsNav />);
    const links = within(nav()).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Profil", "/profil"],
      ["Benachrichtigungen", "/einstellungen/benachrichtigungen"],
      ["Privatsphäre", "/einstellungen/privatsphaere"],
      ["Darstellung", "/einstellungen/darstellung"],
      ["Konto", "/einstellungen/konto"],
    ]);
  });

  it.each([
    ["/profil", "Profil"],
    ["/einstellungen/benachrichtigungen", "Benachrichtigungen"],
    ["/einstellungen/privatsphaere", "Privatsphäre"],
    ["/einstellungen/darstellung", "Darstellung"],
    ["/einstellungen/konto", "Konto"],
  ])("markiert auf %s nur «%s» mit aria-current=page", (path, label) => {
    pathname.mockReturnValue(path);
    render(<SettingsNav />);
    for (const link of within(nav()).getAllByRole("link")) {
      if (link.textContent === label) {
        expect(link).toHaveAttribute("aria-current", "page");
      } else {
        expect(link).not.toHaveAttribute("aria-current");
      }
    }
  });

  it("scrollt die Leiste so, dass der aktive Eintrag sichtbar ist", () => {
    pathname.mockReturnValue("/einstellungen/darstellung");
    // Schmale Leiste (0–300px), der aktive Eintrag liegt rechts ausserhalb (400–500px).
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const [left, width] = this.tagName === "UL" ? [0, 300] : [400, 100];
      return { left, right: left + width, width, top: 0, bottom: 40, height: 40 } as DOMRect;
    });
    render(<SettingsNav />);

    // Mitte des Eintrags (450) in die Mitte der Leiste (150): 300px nach rechts.
    expect(within(nav()).getByRole("list").scrollLeft).toBe(300);
    vi.restoreAllMocks();
  });

  it("scrollt nicht, wenn der aktive Eintrag schon sichtbar ist", () => {
    pathname.mockReturnValue("/profil");
    render(<SettingsNav />);

    expect(within(nav()).getByRole("list").scrollLeft).toBe(0);
  });

  it("markiert ohne passenden Pfad keinen Eintrag", () => {
    pathname.mockReturnValue("/einstellungen");
    render(<SettingsNav />);
    expect(within(nav()).queryByRole("link", { current: "page" })).not.toBeInTheDocument();
  });

  it("ist per Tastatur erreichbar (echte Links in Tab-Reihenfolge)", () => {
    pathname.mockReturnValue("/profil");
    render(<SettingsNav />);
    for (const link of within(nav()).getAllByRole("link")) {
      expect(link.tagName).toBe("A");
      expect(link).not.toHaveAttribute("tabindex");
      link.focus();
      expect(link).toHaveFocus();
    }
  });
});
