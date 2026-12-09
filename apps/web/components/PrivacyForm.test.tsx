import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PrivacySettings } from "@/lib/privacy";
import { mockFetchResponse } from "@/test/auth-mock";

import { PrivacyForm } from "./PrivacyForm";

const initial: PrivacySettings = {
  profileVisibility: "FRIENDS",
  watchlistVisibility: "NOBODY",
  statsVisibility: "FRIENDS",
};

function save() {
  fireEvent.click(screen.getByRole("button", { name: "Einstellungen speichern" }));
}

describe("PrivacyForm", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt die geladenen Werte und den Hinweis zur Profil-Obergrenze", () => {
    render(<PrivacyForm initial={initial} />);
    expect(screen.getByLabelText("Profil")).toHaveValue("FRIENDS");
    expect(screen.getByLabelText("Watchlists")).toHaveValue("NOBODY");
    expect(screen.getByLabelText("Statistiken")).toHaveValue("FRIENDS");
    expect(screen.getByText(/nie offener sichtbar als dein Profil/)).toBeInTheDocument();
    expect(screen.getAllByRole("option", { name: "Nur Freunde" }).length).toBe(3);
  });

  it("sendet PATCH /api/me/privacy mit allen drei Werten und meldet Erfolg", async () => {
    const saved: PrivacySettings = {
      profileVisibility: "PUBLIC",
      watchlistVisibility: "FRIENDS",
      statsVisibility: "FRIENDS",
    };
    const fetchMock = mockFetchResponse(200, { privacy: saved });
    render(<PrivacyForm initial={initial} />);

    fireEvent.change(screen.getByLabelText("Profil"), { target: { value: "PUBLIC" } });
    fireEvent.change(screen.getByLabelText("Watchlists"), { target: { value: "FRIENDS" } });
    save();

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Privatsphäre-Einstellungen gespeichert.",
    );
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/me/privacy");
    expect(init.method).toBe("PATCH");
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual(saved);
  });

  it("zeigt die wirksame Stufe, wenn ein Bereich offener ist als das Profil", () => {
    render(<PrivacyForm initial={initial} />);
    fireEvent.change(screen.getByLabelText("Statistiken"), { target: { value: "PUBLIC" } });
    expect(
      screen.getByText("Wirksam ist «Nur Freunde», weil dein Profil so eingestellt ist."),
    ).toBeInTheDocument();
  });

  it.each([
    [400, "Die Auswahl ist ungültig. Bitte lade die Seite neu und versuche es erneut."],
    [401, "Deine Sitzung ist abgelaufen. Bitte melde dich erneut an."],
    [429, "Zu viele Versuche. Bitte warte einen Moment und versuche es später erneut."],
    [500, "Die Einstellungen konnten nicht gespeichert werden. Bitte versuche es später erneut."],
    [503, "Die Einstellungen konnten nicht gespeichert werden. Bitte versuche es später erneut."],
  ])("zeigt bei Status %i eine deutsche Fehlermeldung", async (status, message) => {
    mockFetchResponse(status, { error: { code: "X", message: "x" } });
    render(<PrivacyForm initial={initial} />);
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("meldet einen Netzwerkfehler", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    render(<PrivacyForm initial={initial} />);
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("Der Server ist nicht erreichbar.");
  });
});
