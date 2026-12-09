import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockFetchResponse } from "@/test/auth-mock";

import UnsubscribePage from "./page";

async function renderPage(params: Record<string, string | string[] | undefined>) {
  render(await UnsubscribePage({ searchParams: Promise.resolve(params) }));
}

function confirm() {
  fireEvent.click(screen.getByRole("button", { name: "E-Mails abbestellen" }));
}

describe("/email-abmelden", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("meldet nicht beim Öffnen ab, sondern erst nach Bestätigung per Button", async () => {
    const fetchMock = mockFetchResponse(204);
    await renderPage({ token: "user1.signatur" });

    expect(
      screen.getByRole("heading", { level: 1, name: "E-Mail-Benachrichtigungen abbestellen" }),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    confirm();

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Du erhältst keine E-Mail-Benachrichtigungen mehr.",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/alerts/unsubscribe");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ token: "user1.signatur" });
    expect(screen.queryByRole("button", { name: "E-Mails abbestellen" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Einstellungen" })).toHaveAttribute(
      "href",
      "/einstellungen/benachrichtigungen",
    );
  });

  it("zeigt bei ungültigem Token (400) den Fehlerzustand", async () => {
    mockFetchResponse(400, { error: { code: "INVALID_TOKEN", message: "x" } });
    await renderPage({ token: "manipuliert" });

    confirm();

    expect(await screen.findByRole("alert")).toHaveTextContent("Der Abmeldelink ist ungültig.");
    expect(screen.queryByRole("button", { name: "E-Mails abbestellen" })).not.toBeInTheDocument();
  });

  it("zeigt bei anderen Fehlern (z. B. 429) einen Hinweis und lässt erneut versuchen", async () => {
    mockFetchResponse(429, { error: { code: "RATE_LIMITED", message: "x" } });
    await renderPage({ token: "user1.signatur" });

    confirm();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Das hat nicht geklappt. Bitte versuche es später erneut.",
    );
    expect(screen.getByRole("button", { name: "E-Mails abbestellen" })).toBeEnabled();
  });

  it("zeigt ohne Token direkt den Fehlerzustand", async () => {
    const fetchMock = mockFetchResponse(204);
    await renderPage({});
    expect(screen.getByRole("alert")).toHaveTextContent("Der Abmeldelink ist ungültig.");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("verwirft mehrfach übergebene Tokens", async () => {
    await renderPage({ token: ["a", "b"] });
    expect(screen.getByRole("alert")).toHaveTextContent("Der Abmeldelink ist ungültig.");
  });
});
