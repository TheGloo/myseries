import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockFetchResponse, routerMock } from "@/test/auth-mock";

import { ACCOUNT_DELETED_PATH, DeleteAccountForm } from "./DeleteAccountForm";

vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));

function submit(password: string, confirm: boolean) {
  fireEvent.change(screen.getByLabelText("Passwort"), { target: { value: password } });
  const checkbox = screen.getByRole("checkbox", { name: /endgültig gelöscht/ });
  if (confirm !== (checkbox as HTMLInputElement).checked) {
    fireEvent.click(checkbox);
  }
  fireEvent.click(screen.getByRole("button", { name: "Konto endgültig löschen" }));
}

describe("DeleteAccountForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("verlangt Passwort und Bestätigung, bevor etwas gesendet wird", async () => {
    const fetchMock = mockFetchResponse(204);
    render(<DeleteAccountForm />);

    submit("", false);

    expect(await screen.findByText("Bitte gib dein Passwort ein.")).toBeInTheDocument();
    expect(
      screen.getByText("Bitte bestätige, dass du dein Konto endgültig löschen willst."),
    ).toBeInTheDocument();
    expect(screen.getByRole("checkbox")).toHaveAttribute("aria-invalid", "true");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("löscht das Konto via POST /api/me/delete und leitet zur Anmeldung", async () => {
    const fetchMock = mockFetchResponse(204);
    render(<DeleteAccountForm />);

    submit("mein-passwort", true);

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith(ACCOUNT_DELETED_PATH));
    expect(routerMock.refresh).toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/me/delete");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ password: "mein-passwort" });
    expect(ACCOUNT_DELETED_PATH).toBe("/login?konto=geloescht");
  });

  it("meldet ein falsches Passwort am Feld und bleibt auf der Seite", async () => {
    mockFetchResponse(401, { error: { code: "INVALID_CREDENTIALS", message: "x" } });
    render(<DeleteAccountForm />);

    submit("falsch", true);

    expect(await screen.findByText("Das Passwort ist falsch.")).toBeInTheDocument();
    expect(routerMock.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Konto endgültig löschen" })).toBeEnabled();
  });

  it("zeigt andere Fehler als Meldung", async () => {
    mockFetchResponse(429, { error: { code: "RATE_LIMITED", message: "x" } });
    render(<DeleteAccountForm />);

    submit("mein-passwort", true);

    expect(await screen.findByRole("alert")).toHaveTextContent("Zu viele Versuche.");
    expect(routerMock.replace).not.toHaveBeenCalled();
  });
});
