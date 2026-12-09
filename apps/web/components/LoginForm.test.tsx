import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockFetchResponse, routerMock, userFixture } from "@/test/auth-mock";

import { LoginForm } from "./LoginForm";

vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));

function fillAndSubmit(email: string, password: string) {
  fireEvent.change(screen.getByLabelText("E-Mail"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Passwort"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Anmelden" }));
}

describe("LoginForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("verlangt E-Mail und Passwort, bevor die API aufgerufen wird", async () => {
    const fetchMock = mockFetchResponse(200, { user: userFixture });
    render(<LoginForm next="/" />);

    fillAndSubmit("", "");

    expect(await screen.findByText("Bitte gib deine E-Mail-Adresse ein.")).toBeInTheDocument();
    expect(screen.getByText("Bitte gib dein Passwort ein.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("meldet an und leitet auf next weiter", async () => {
    const fetchMock = mockFetchResponse(200, { user: userFixture });
    render(<LoginForm next="/profil" />);

    fillAndSubmit(" anna@example.com ", "sehr-geheim-123");

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/profil"));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/auth/login");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "anna@example.com",
      password: "sehr-geheim-123",
    });
  });

  it("zeigt bei 401 eine verständliche Meldung", async () => {
    mockFetchResponse(401, { error: { code: "INVALID_CREDENTIALS", message: "x" } });
    render(<LoginForm next="/" />);

    fillAndSubmit("anna@example.com", "falsch");

    expect(await screen.findByRole("alert")).toHaveTextContent("E-Mail oder Passwort ist falsch.");
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it("zeigt bei 429 einen Hinweis auf zu viele Versuche", async () => {
    mockFetchResponse(429, { error: { code: "RATE_LIMITED", message: "x" } });
    render(<LoginForm next="/" />);

    fillAndSubmit("anna@example.com", "falsch");

    expect(await screen.findByRole("alert")).toHaveTextContent("Zu viele Versuche.");
  });

  it("verlinkt die Registrierung mit dem next-Parameter", () => {
    render(<LoginForm next="/profil" />);
    expect(screen.getByRole("link", { name: "Registrieren" })).toHaveAttribute(
      "href",
      "/registrieren?next=%2Fprofil",
    );
  });
});
