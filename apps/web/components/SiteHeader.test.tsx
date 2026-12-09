import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockFetchResponse, routerMock, userFixture } from "@/test/auth-mock";

import { SiteHeader } from "./SiteHeader";

const getCurrentUser = vi.fn();

vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));
vi.mock("@/lib/session", () => ({ getCurrentUser: () => getCurrentUser() }));

describe("SiteHeader", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt ohne Login die Links Anmelden und Registrieren", async () => {
    getCurrentUser.mockResolvedValue(null);
    render(await SiteHeader());

    expect(screen.getByRole("link", { name: "Suche" })).toHaveAttribute("href", "/search");
    expect(screen.getByRole("link", { name: "Anmelden" })).toHaveAttribute("href", "/login");
    expect(screen.getByRole("link", { name: "Registrieren" })).toHaveAttribute(
      "href",
      "/registrieren",
    );
    expect(screen.queryByRole("button", { name: "Abmelden" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Watchlists" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Benachrichtigungen/ })).not.toBeInTheDocument();
  });

  it("zeigt eingeloggt den Anzeigenamen und meldet per Button ab", async () => {
    getCurrentUser.mockResolvedValue(userFixture);
    const fetchMock = mockFetchResponse(204);
    render(await SiteHeader());

    expect(screen.getByRole("link", { name: "Anna Muster" })).toHaveAttribute("href", "/profil");
    expect(screen.getByRole("link", { name: "Watchlists" })).toHaveAttribute("href", "/watchlists");
    expect(screen.getByRole("link", { name: "Freunde" })).toHaveAttribute("href", "/freunde");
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

  it("zeigt den Themen-Umschalter mit dem übergebenen Thema", async () => {
    getCurrentUser.mockResolvedValue(null);
    render(await SiteHeader({ theme: "toxic" }));

    expect(screen.getByRole("radiogroup", { name: "Farbthema" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Toxic" })).toHaveAttribute("aria-checked", "true");
  });
});
