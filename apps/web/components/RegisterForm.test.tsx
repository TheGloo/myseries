import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockFetchResponse, routerMock, userFixture } from "@/test/auth-mock";

import { RegisterForm } from "./RegisterForm";

vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));

function fill(values: Partial<Record<string, string>>) {
  const labels: Record<string, string> = {
    email: "E-Mail",
    password: "Passwort",
    username: "Benutzername",
    displayName: "Anzeigename (optional)",
  };
  for (const [key, value] of Object.entries(values)) {
    fireEvent.change(screen.getByLabelText(labels[key]!), { target: { value } });
  }
}

const validValues = {
  email: "anna@example.com",
  password: "sehr-geheim-123",
  username: "Anna",
  displayName: "Anna Muster",
};

function submit() {
  fireEvent.click(screen.getByRole("button", { name: "Registrieren" }));
}

describe("RegisterForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt Validierungsfehler und sendet nichts an die API", async () => {
    const fetchMock = mockFetchResponse(201, { user: userFixture });
    render(<RegisterForm next="/" />);

    fill({ email: "keine-mail", password: "kurz", username: "a!" });
    submit();

    expect(await screen.findByText("Ungültige E-Mail-Adresse.")).toBeInTheDocument();
    expect(
      screen.getByText("Das Passwort muss mindestens 10 Zeichen lang sein."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Benutzername: 3–30 Zeichen, nur Buchstaben, Ziffern und Unterstrich."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Passwort")).toHaveAttribute("aria-invalid", "true");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("registriert über /api/auth/register und leitet auf next weiter", async () => {
    const fetchMock = mockFetchResponse(201, { user: userFixture });
    render(<RegisterForm next="/profil" />);

    fill(validValues);
    submit();

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/profil"));
    expect(routerMock.refresh).toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/auth/register");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "anna@example.com",
      password: "sehr-geheim-123",
      username: "anna",
      displayName: "Anna Muster",
    });
  });

  it.each([
    [409, "EMAIL_TAKEN", "Diese E-Mail-Adresse ist bereits registriert."],
    [409, "USERNAME_TAKEN", "Dieser Benutzername ist bereits vergeben."],
    [
      429,
      "RATE_LIMITED",
      "Zu viele Versuche. Bitte warte einen Moment und versuche es später erneut.",
    ],
  ])("zeigt bei Status %i (%s) eine verständliche Meldung", async (status, code, message) => {
    mockFetchResponse(status, { error: { code, message: "egal" } });
    render(<RegisterForm next="/" />);

    fill(validValues);
    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(routerMock.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Registrieren" })).toBeEnabled();
  });

  it("zeigt eine Meldung, wenn der Server nicht erreichbar ist", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    render(<RegisterForm next="/" />);

    fill(validValues);
    submit();

    expect(await screen.findByRole("alert")).toHaveTextContent("Der Server ist nicht erreichbar");
  });
});
