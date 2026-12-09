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

  it("verknüpft Feldfehler per aria-describedby und markiert Felder als ungültig", async () => {
    mockFetchResponse(200, { user: userFixture });
    render(<LoginForm next="/" />);

    const email = screen.getByLabelText("E-Mail");
    const password = screen.getByLabelText("Passwort");
    expect(email).not.toHaveAttribute("aria-invalid");
    expect(email).not.toHaveAttribute("aria-describedby");

    fillAndSubmit("", "");

    const emailError = await screen.findByText("Bitte gib deine E-Mail-Adresse ein.");
    const passwordError = screen.getByText("Bitte gib dein Passwort ein.");
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(password).toHaveAttribute("aria-invalid", "true");
    expect(emailError.id).not.toBe("");
    expect(email).toHaveAttribute("aria-describedby", emailError.id);
    expect(password).toHaveAttribute("aria-describedby", passwordError.id);
    expect(email).toHaveAccessibleDescription("Bitte gib deine E-Mail-Adresse ein.");
  });

  it("zeigt den Lade-Zustand und verhindert eine Doppelabsendung", async () => {
    let resolveFetch: (response: Response) => void = () => undefined;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<LoginForm next="/" />);

    fillAndSubmit("anna@example.com", "falsch");

    const button = await screen.findByRole("button", { name: "Wird angemeldet …" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");

    // Erneutes Absenden (z. B. Enter im Feld) löst keine zweite Anfrage aus.
    fireEvent.submit(screen.getByRole("form", { name: "Anmelden" }));
    fireEvent.submit(screen.getByRole("form", { name: "Anmelden" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch(
      new Response(JSON.stringify({ error: { code: "INVALID_CREDENTIALS", message: "x" } }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("E-Mail oder Passwort ist falsch.");
    const idle = screen.getByRole("button", { name: "Anmelden" });
    expect(idle).toBeEnabled();
    expect(idle).toHaveAttribute("aria-busy", "false");
  });

  it("verlinkt die Registrierung mit dem next-Parameter", () => {
    render(<LoginForm next="/profil" />);
    expect(screen.getByRole("link", { name: "Registrieren" })).toHaveAttribute(
      "href",
      "/registrieren?next=%2Fprofil",
    );
  });
});
