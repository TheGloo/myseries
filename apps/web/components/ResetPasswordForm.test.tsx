import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockFetchResponse, routerMock } from "@/test/auth-mock";

import { ResetPasswordForm, RESET_SUCCESS_PATH } from "./ResetPasswordForm";

vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));

function submit(password: string, confirm: string) {
  fireEvent.change(screen.getByLabelText("Neues Passwort"), { target: { value: password } });
  fireEvent.change(screen.getByLabelText("Passwort bestätigen"), { target: { value: confirm } });
  fireEvent.click(screen.getByRole("button", { name: "Passwort speichern" }));
}

describe("ResetPasswordForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("verlangt mindestens 10 Zeichen und eine passende Bestätigung", async () => {
    const fetchMock = mockFetchResponse(204);
    render(<ResetPasswordForm token="abc" />);

    submit("kurz", "anders");

    expect(
      await screen.findByText("Das Passwort muss mindestens 10 Zeichen lang sein."),
    ).toBeInTheDocument();
    expect(screen.getByText("Die Passwörter stimmen nicht überein.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("meldet eine abweichende Bestätigung auch bei gültigem Passwort", async () => {
    const fetchMock = mockFetchResponse(204);
    render(<ResetPasswordForm token="abc" />);

    submit("sehr-geheim-123", "sehr-geheim-124");

    expect(await screen.findByText("Die Passwörter stimmen nicht überein.")).toBeInTheDocument();
    expect(screen.getByLabelText("Passwort bestätigen")).toHaveAttribute("aria-invalid", "true");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("setzt das Passwort und leitet mit Erfolgsmeldung auf /login weiter", async () => {
    const fetchMock = mockFetchResponse(204);
    render(<ResetPasswordForm token="tok-123" />);

    submit("sehr-geheim-123", "sehr-geheim-123");

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith(RESET_SUCCESS_PATH));
    expect(RESET_SUCCESS_PATH).toBe("/login?passwort=neu");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/auth/password-reset/confirm");
    expect(JSON.parse(String(init.body))).toEqual({
      token: "tok-123",
      password: "sehr-geheim-123",
    });
  });

  it("zeigt bei ungültigem Token einen Hinweis mit Link zu /passwort-vergessen", async () => {
    mockFetchResponse(400, { error: { code: "INVALID_TOKEN", message: "x" } });
    render(<ResetPasswordForm token="abgelaufen" />);

    submit("sehr-geheim-123", "sehr-geheim-123");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Der Link ist ungültig oder abgelaufen.",
    );
    expect(screen.getByRole("link", { name: "Neuen Link anfordern" })).toHaveAttribute(
      "href",
      "/passwort-vergessen",
    );
    expect(screen.queryByRole("button", { name: "Passwort speichern" })).not.toBeInTheDocument();
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it("entfernt den Token beim Laden aus der URL und setzt das Passwort trotzdem", async () => {
    window.history.replaceState(null, "", "/passwort-neu?token=geheim-42&x=1#top");
    const fetchMock = mockFetchResponse(204);
    render(<ResetPasswordForm token="geheim-42" />);

    await waitFor(() => expect(window.location.search).toBe("?x=1"));
    expect(window.location.pathname).toBe("/passwort-neu");
    expect(window.location.hash).toBe("#top");
    expect(window.location.href).not.toContain("geheim-42");

    submit("sehr-geheim-123", "sehr-geheim-123");

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith(RESET_SUCCESS_PATH));
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({ token: "geheim-42" });
    window.history.replaceState(null, "", "/");
  });

  it("zeigt ohne Token direkt den Hinweis", () => {
    render(<ResetPasswordForm token={null} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Der Link ist ungültig oder abgelaufen.");
  });
});
