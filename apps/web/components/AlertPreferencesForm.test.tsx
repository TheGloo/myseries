import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AlertPreferences } from "@/lib/alerts";
import { type MockRequest, mockWatchlistApi, requestsOf } from "@/test/watchlist-mock";

import { AlertPreferencesForm } from "./AlertPreferencesForm";

const stored: AlertPreferences = {
  newSeason: true,
  newEpisode: false,
  releaseDate: true,
  emailEnabled: true,
  reminderDaysBefore: 3,
};

function api(onPut: (request: MockRequest) => { status?: number; body?: unknown }) {
  return mockWatchlistApi((request) => {
    if (request.method === "GET" && request.url === "/api/alerts/preferences") {
      return { body: stored };
    }
    return onPut(request);
  });
}

describe("AlertPreferencesForm", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lädt die gespeicherten Einstellungen", async () => {
    api(() => ({ status: 500 }));
    render(<AlertPreferencesForm />);

    expect(await screen.findByRole("checkbox", { name: "Neue Staffel" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Neue Episode" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Erscheinungstermin" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "E-Mail-Benachrichtigungen" })).toBeChecked();
    expect(screen.getByLabelText("Erinnerung vor Erscheinungsterminen")).toHaveValue("before");
    expect(screen.getByLabelText("Tage vorher")).toHaveValue(3);
  });

  it("speichert die Einstellungen und zeigt eine Erfolgsmeldung", async () => {
    const saved: AlertPreferences = {
      newSeason: false,
      newEpisode: false,
      releaseDate: true,
      emailEnabled: false,
      reminderDaysBefore: 0,
    };
    const fetchMock = api(() => ({ body: saved }));
    render(<AlertPreferencesForm />);

    fireEvent.click(await screen.findByRole("checkbox", { name: "Neue Staffel" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "E-Mail-Benachrichtigungen" }));
    fireEvent.change(screen.getByLabelText("Erinnerung vor Erscheinungsterminen"), {
      target: { value: "same-day" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Einstellungen speichern" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Benachrichtigungen gespeichert.");
    const put = requestsOf(fetchMock).find((request) => request.method === "PUT");
    expect(put).toEqual({ method: "PUT", url: "/api/alerts/preferences", body: saved });
    expect(screen.queryByLabelText("Tage vorher")).not.toBeInTheDocument();
  });

  it("speichert «aus» als null", async () => {
    const fetchMock = api(() => ({ body: { ...stored, reminderDaysBefore: null } }));
    render(<AlertPreferencesForm />);

    fireEvent.change(await screen.findByLabelText("Erinnerung vor Erscheinungsterminen"), {
      target: { value: "off" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Einstellungen speichern" }));

    await screen.findByRole("status");
    const put = requestsOf(fetchMock).find((request) => request.method === "PUT");
    expect(put?.body).toMatchObject({ reminderDaysBefore: null });
  });

  it("zeigt Validierungsfehler bei ungültigen Tagen und sendet nichts", async () => {
    const fetchMock = api(() => ({ body: stored }));
    render(<AlertPreferencesForm />);

    const days = await screen.findByLabelText("Tage vorher");
    for (const value of ["31", "0", ""]) {
      fireEvent.change(days, { target: { value } });
      fireEvent.click(screen.getByRole("button", { name: "Einstellungen speichern" }));
      expect(
        await screen.findByText("Bitte gib eine ganze Zahl von 1 bis 30 Tagen ein."),
      ).toBeInTheDocument();
      expect(days).toHaveAttribute("aria-invalid", "true");
    }
    expect(requestsOf(fetchMock).some((request) => request.method === "PUT")).toBe(false);
  });

  it("zeigt Validierungsfehler der API an", async () => {
    api(() => ({ status: 400, body: { error: { code: "VALIDATION_ERROR", message: "x" } } }));
    render(<AlertPreferencesForm />);

    fireEvent.click(await screen.findByRole("button", { name: "Einstellungen speichern" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Die Eingaben sind ungültig.");
  });

  it("zeigt eine Fehlermeldung, wenn das Speichern fehlschlägt", async () => {
    api(() => ({ status: 500, body: { error: { code: "INTERNAL", message: "x" } } }));
    render(<AlertPreferencesForm />);

    fireEvent.click(await screen.findByRole("button", { name: "Einstellungen speichern" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Die Benachrichtigungen konnten nicht gespeichert werden.",
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("zeigt einen Fehlerzustand, wenn das Laden fehlschlägt", async () => {
    mockWatchlistApi(() => ({ status: 500, body: { error: { code: "INTERNAL" } } }));
    render(<AlertPreferencesForm />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Die Einstellungen konnten nicht geladen werden.",
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
