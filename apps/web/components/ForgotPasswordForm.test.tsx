import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockFetchResponse } from "@/test/auth-mock";

import { ForgotPasswordForm, RESET_REQUESTED_MESSAGE } from "./ForgotPasswordForm";

function submit(email: string) {
  fireEvent.change(screen.getByLabelText("E-Mail"), { target: { value: email } });
  fireEvent.click(screen.getByRole("button", { name: "Link anfordern" }));
}

describe("ForgotPasswordForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("validiert die E-Mail-Adresse vor dem API-Aufruf", async () => {
    const fetchMock = mockFetchResponse(202);
    render(<ForgotPasswordForm />);

    submit("keine-mail");

    expect(await screen.findByText("Ungültige E-Mail-Adresse.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("zeigt nach dem Absenden die neutrale Bestätigung", async () => {
    const fetchMock = mockFetchResponse(202);
    render(<ForgotPasswordForm />);

    submit(" anna@example.com ");

    expect(await screen.findByRole("status")).toHaveTextContent(RESET_REQUESTED_MESSAGE);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/auth/password-reset/request");
    expect(JSON.parse(String(init.body))).toEqual({ email: "anna@example.com" });
  });

  it("zeigt dieselbe Bestätigung auch bei einer unerwarteten 4xx-Antwort", async () => {
    mockFetchResponse(400, { error: { code: "VALIDATION_ERROR", message: "x" } });
    render(<ForgotPasswordForm />);

    submit("unbekannt@example.com");

    expect(await screen.findByRole("status")).toHaveTextContent(RESET_REQUESTED_MESSAGE);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("meldet zu viele Anfragen, ohne etwas über die Adresse zu verraten", async () => {
    mockFetchResponse(429, { error: { code: "RATE_LIMITED", message: "x" } });
    render(<ForgotPasswordForm />);

    submit("anna@example.com");

    expect(await screen.findByRole("alert")).toHaveTextContent("Zu viele Versuche.");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
