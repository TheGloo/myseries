import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockFetchResponse } from "@/test/auth-mock";

import { ChangePasswordForm } from "./ChangePasswordForm";

function submit(current: string, next: string, confirm: string) {
  fireEvent.change(screen.getByLabelText("Aktuelles Passwort"), { target: { value: current } });
  fireEvent.change(screen.getByLabelText("Neues Passwort"), { target: { value: next } });
  fireEvent.change(screen.getByLabelText("Neues Passwort bestätigen"), {
    target: { value: confirm },
  });
  fireEvent.click(screen.getByRole("button", { name: "Passwort ändern" }));
}

describe("ChangePasswordForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("prüft die Bestätigung des neuen Passworts", async () => {
    const fetchMock = mockFetchResponse(204);
    render(<ChangePasswordForm />);

    submit("altes-passwort", "neues-passwort-1", "neues-passwort-2");

    expect(await screen.findByText("Die Passwörter stimmen nicht überein.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ändert das Passwort via POST /api/me/password", async () => {
    const fetchMock = mockFetchResponse(204);
    render(<ChangePasswordForm />);

    submit("altes-passwort", "neues-passwort-1", "neues-passwort-1");

    expect(await screen.findByRole("status")).toHaveTextContent("Passwort geändert.");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/me/password");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      currentPassword: "altes-passwort",
      newPassword: "neues-passwort-1",
    });
    expect(screen.getByLabelText("Aktuelles Passwort")).toHaveValue("");
  });

  it("meldet ein falsches aktuelles Passwort am Feld", async () => {
    mockFetchResponse(401, { error: { code: "INVALID_CREDENTIALS", message: "x" } });
    render(<ChangePasswordForm />);

    submit("falsch", "neues-passwort-1", "neues-passwort-1");

    expect(await screen.findByText("Das aktuelle Passwort ist falsch.")).toBeInTheDocument();
  });

  it("meldet zu viele Versuche bei 429", async () => {
    mockFetchResponse(429, { error: { code: "RATE_LIMITED", message: "x" } });
    render(<ChangePasswordForm />);

    submit("falsch", "neues-passwort-1", "neues-passwort-1");

    expect(await screen.findByRole("alert")).toHaveTextContent("Zu viele Versuche.");
  });
});
