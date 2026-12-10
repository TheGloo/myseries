import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockFetchResponse, routerMock, userFixture } from "@/test/auth-mock";

import { ProfileForm } from "./ProfileForm";

vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));

function save() {
  fireEvent.click(screen.getByRole("button", { name: "Profil speichern" }));
}

describe("ProfileForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("füllt die Felder mit den aktuellen Werten", () => {
    render(<ProfileForm user={userFixture} />);
    expect(screen.getByLabelText("Anzeigename")).toHaveValue("Anna Muster");
    expect(screen.getByLabelText("Benutzername")).toHaveValue("anna");
    expect(screen.queryByLabelText("Avatar-URL")).not.toBeInTheDocument();
  });

  it("speichert via PATCH /api/me/profile und lädt die Seite neu", async () => {
    const fetchMock = mockFetchResponse(200, { user: { ...userFixture, username: "anna_m" } });
    render(<ProfileForm user={userFixture} />);

    fireEvent.change(screen.getByLabelText("Benutzername"), { target: { value: " Anna_M " } });
    save();

    expect(await screen.findByRole("status")).toHaveTextContent("Profil gespeichert.");
    expect(routerMock.refresh).toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/me/profile");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(String(init.body))).toEqual({
      displayName: "Anna Muster",
      username: "anna_m",
    });
  });

  it("zeigt bei 409 an, dass der Benutzername vergeben ist", async () => {
    mockFetchResponse(409, { error: { code: "USERNAME_TAKEN", message: "x" } });
    render(<ProfileForm user={userFixture} />);

    fireEvent.change(screen.getByLabelText("Benutzername"), { target: { value: "bert" } });
    save();

    expect(
      await screen.findByText("Dieser Benutzername ist bereits vergeben."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Benutzername")).toHaveAttribute("aria-invalid", "true");
    expect(routerMock.refresh).not.toHaveBeenCalled();
  });

  it("zeigt bei 401 einen Hinweis auf die abgelaufene Sitzung", async () => {
    mockFetchResponse(401, { error: { code: "UNAUTHENTICATED", message: "x" } });
    render(<ProfileForm user={userFixture} />);

    save();

    expect(await screen.findByRole("alert")).toHaveTextContent("Deine Sitzung ist abgelaufen.");
  });
});
