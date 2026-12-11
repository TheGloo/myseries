import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockFetchResponse, routerMock, userFixture } from "@/test/auth-mock";

import { SiteHeader } from "./SiteHeader";

const getCurrentUser = vi.fn();

const pathname = vi.fn<() => string | null>(() => "/");

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
  usePathname: () => pathname(),
}));
vi.mock("@/lib/session", () => ({ getCurrentUser: () => getCurrentUser() }));

describe("SiteHeader", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pathname.mockReturnValue("/");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt ohne Login die Links Anmelden und Registrieren", async () => {
    getCurrentUser.mockResolvedValue(null);
    render(await SiteHeader());

    expect(screen.getByRole("link", { name: "Suche" })).toHaveAttribute("href", "/#suche");
    expect(screen.getByRole("link", { name: "Anmelden" })).toHaveAttribute("href", "/login");
    expect(screen.getByRole("link", { name: "Registrieren" })).toHaveAttribute(
      "href",
      "/registrieren",
    );
    expect(screen.queryByRole("button", { name: "Abmelden" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Watchlists" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Demnächst" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Benachrichtigungen/ })).not.toBeInTheDocument();
  });

  it("zeigt eingeloggt keinen Anzeigenamen und meldet per Button ab", async () => {
    getCurrentUser.mockResolvedValue(userFixture);
    const fetchMock = mockFetchResponse(204);
    render(await SiteHeader());

    // Weder Anzeigename noch Benutzername erscheinen (Desktop und Mobile-Menü nutzen dieselbe Liste).
    expect(screen.queryByRole("link", { name: /Anna Muster/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Anna Muster/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^anna$/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/^anna$/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Watchlists" })).toHaveAttribute("href", "/watchlists");
    expect(screen.getByRole("link", { name: "Freunde" })).toHaveAttribute("href", "/freunde");
    expect(screen.getByRole("link", { name: "Demnächst" })).toHaveAttribute("href", "/demnaechst");
    expect(screen.getByRole("link", { name: "Mein Profil" })).toHaveAttribute("href", "/u/anna");
    expect(screen.getByRole("link", { name: "Einstellungen" })).toHaveAttribute(
      "href",
      "/einstellungen/privatsphaere",
    );
    expect(screen.queryByRole("link", { name: "Anmelden" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Benachrichtigungen/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Abmelden" }));

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/login"));
    // Die Glocke lädt zusätzlich den Zähler; hier zählt nur der Logout-Aufruf.
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    const logoutCall = calls.find(([url]) => url === "/api/auth/logout");
    expect(logoutCall).toBeDefined();
    const [, init] = logoutCall ?? ["", {}];
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
  });

  it("zeigt einen Fehler, wenn das Abmelden scheitert", async () => {
    getCurrentUser.mockResolvedValue(userFixture);
    mockFetchResponse(500, { error: { code: "INTERNAL_ERROR", message: "x" } });
    render(await SiteHeader());

    fireEvent.click(screen.getByRole("button", { name: "Abmelden" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Abmelden fehlgeschlagen");
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it("zeigt keinen Themen-Umschalter mehr (der liegt unter Einstellungen → Darstellung)", async () => {
    getCurrentUser.mockResolvedValue(userFixture);
    render(await SiteHeader());

    expect(screen.queryByRole("radiogroup", { name: "Farbthema" })).not.toBeInTheDocument();
  });

  it("verlinkt den Schriftzug auf die Startseite", async () => {
    getCurrentUser.mockResolvedValue(null);
    render(await SiteHeader());

    expect(screen.getByRole("link", { name: "MySeries" })).toHaveAttribute("href", "/");
  });

  it("hebt den aktiven Link hervor", async () => {
    getCurrentUser.mockResolvedValue(userFixture);
    mockFetchResponse(200, { count: 0 });
    pathname.mockReturnValue("/einstellungen/alerts");
    render(await SiteHeader());

    expect(screen.getByRole("link", { name: "Einstellungen" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Watchlists" })).not.toHaveAttribute("aria-current");
  });

  it("markiert Einstellungen auf /profil als aktiv", async () => {
    getCurrentUser.mockResolvedValue(userFixture);
    mockFetchResponse(200, { count: 0 });
    pathname.mockReturnValue("/profil");
    render(await SiteHeader());

    expect(screen.getByRole("link", { name: "Einstellungen" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Mein Profil" })).not.toHaveAttribute("aria-current");
  });

  describe("Mobile-Menü", () => {
    async function renderLoggedIn() {
      getCurrentUser.mockResolvedValue(userFixture);
      mockFetchResponse(200, { count: 0 });
      render(await SiteHeader());
      const button = screen.getByRole("button", { name: "Menü" });
      const nav = screen.getByRole("navigation", { name: "Hauptnavigation" });
      return { button, nav };
    }

    it("verknüpft den Menü-Button mit der Navigation und ist anfangs zu", async () => {
      const { button, nav } = await renderLoggedIn();

      expect(button).toHaveAttribute("aria-expanded", "false");
      expect(button).toHaveAttribute("aria-controls", nav.id);
      expect(nav).toHaveAttribute("data-open", "false");
    });

    it("öffnet und schliesst per Klick", async () => {
      const { button, nav } = await renderLoggedIn();

      fireEvent.click(button);
      expect(button).toHaveAttribute("aria-expanded", "true");
      expect(nav).toHaveAttribute("data-open", "true");

      fireEvent.click(button);
      expect(button).toHaveAttribute("aria-expanded", "false");
      expect(nav).toHaveAttribute("data-open", "false");
    });

    it("schliesst mit Escape und gibt den Fokus an den Button zurück", async () => {
      const { button, nav } = await renderLoggedIn();

      fireEvent.click(button);
      const link = screen.getByRole("link", { name: "Freunde" });
      link.focus();
      fireEvent.keyDown(link, { key: "Escape" });

      expect(button).toHaveAttribute("aria-expanded", "false");
      expect(nav).toHaveAttribute("data-open", "false");
      expect(button).toHaveFocus();
    });

    it("schliesst nach einem Klick auf einen Link", async () => {
      const { button, nav } = await renderLoggedIn();

      fireEvent.click(button);
      fireEvent.click(screen.getByRole("link", { name: "Watchlists" }));

      expect(button).toHaveAttribute("aria-expanded", "false");
      expect(nav).toHaveAttribute("data-open", "false");
    });

    it("schliesst bei einem Tipp ausserhalb der Kopfzeile, nicht aber innerhalb", async () => {
      const { button, nav } = await renderLoggedIn();
      const outside = document.createElement("main");
      document.body.append(outside);

      fireEvent.click(button);
      fireEvent.pointerDown(screen.getByRole("link", { name: "Freunde" }));
      expect(nav).toHaveAttribute("data-open", "true");

      fireEvent.pointerDown(outside);
      expect(button).toHaveAttribute("aria-expanded", "false");
      expect(nav).toHaveAttribute("data-open", "false");
      outside.remove();
    });

    it("setzt beim Klick auf «Suche» den Fokus ins Suchfeld der Startseite", async () => {
      const { button } = await renderLoggedIn();
      const field = document.createElement("input");
      field.id = "search-q";
      document.body.append(field);

      fireEvent.click(button);
      fireEvent.click(screen.getByRole("link", { name: "Suche" }));

      expect(field).toHaveFocus();
      expect(button).toHaveAttribute("aria-expanded", "false");
      field.remove();
    });

    it("lässt Glocke und Schriftzug ausserhalb der aufklappbaren Listen", async () => {
      const { nav } = await renderLoggedIn();
      const bell = screen.getByRole("button", { name: /Benachrichtigungen/ });

      for (const list of nav.querySelectorAll("ul")) {
        expect(list).not.toContainElement(bell);
      }
      expect(nav).not.toContainElement(screen.getByRole("link", { name: "MySeries" }));
    });

    it("setzt die Glocke direkt vor «Mein Profil»", async () => {
      await renderLoggedIn();
      const bell = screen.getByRole("button", { name: /Benachrichtigungen/ });
      const profile = screen.getByRole("link", { name: "Mein Profil" });
      const focusable = Array.from(
        document.querySelectorAll<HTMLElement>("header a[href], header button"),
      );

      expect(focusable.indexOf(profile) - focusable.indexOf(bell)).toBe(1);
    });
  });
});
