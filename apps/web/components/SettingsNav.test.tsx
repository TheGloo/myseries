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

  it("verlinkt die bestehenden Routen in der Reihenfolge Profil, Benachrichtigungen, Privatsphäre", () => {
    pathname.mockReturnValue("/profil");
    render(<SettingsNav />);
    const links = within(nav()).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Profil", "/profil"],
      ["Benachrichtigungen", "/einstellungen/benachrichtigungen"],
      ["Privatsphäre", "/einstellungen/privatsphaere"],
    ]);
  });

  it.each([
    ["/profil", "Profil"],
    ["/einstellungen/benachrichtigungen", "Benachrichtigungen"],
    ["/einstellungen/privatsphaere", "Privatsphäre"],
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
