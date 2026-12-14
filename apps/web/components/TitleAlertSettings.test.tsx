import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  AlertPreferences,
  TitleAlertOverrides,
  TitleAlertSettingsResponse,
} from "@/lib/alerts";
import { type MockRequest, mockWatchlistApi, requestsOf } from "@/test/watchlist-mock";

import { TitleAlertSettings } from "./TitleAlertSettings";

const preferences: AlertPreferences = {
  newSeason: true,
  newEpisode: false,
  releaseDate: true,
  emailEnabled: true,
  reminderDaysBefore: 2,
};

const defaults: TitleAlertOverrides = {
  enabled: true,
  newSeason: null,
  newEpisode: null,
  releaseDate: null,
  reminderOverride: false,
  reminderDaysBefore: null,
};

function settingsResponse(
  titleId: string,
  overrides: TitleAlertOverrides,
  isCustomized: boolean,
): TitleAlertSettingsResponse {
  return {
    titleId,
    overrides,
    isCustomized,
    effective: {
      enabled: overrides.enabled,
      newSeason: overrides.enabled && (overrides.newSeason ?? preferences.newSeason),
      newEpisode: overrides.enabled && (overrides.newEpisode ?? preferences.newEpisode),
      releaseDate: overrides.enabled && (overrides.releaseDate ?? preferences.releaseDate),
      emailEnabled: preferences.emailEnabled,
      reminderDaysBefore: !overrides.enabled
        ? null
        : overrides.reminderOverride
          ? overrides.reminderDaysBefore
          : preferences.reminderDaysBefore,
    },
  };
}

const membership = {
  watchlistId: "wl-default",
  watchlistName: "Meine Watchlist",
  isDefault: true,
  itemId: "i1",
  status: "PLANNED",
};

interface ApiOptions {
  titleId?: string;
  overrides?: TitleAlertOverrides;
  isCustomized?: boolean;
  memberships?: unknown[];
  onWrite?: (request: MockRequest) => { status?: number; body?: unknown };
}

function api({
  titleId = "tv-1399",
  overrides = defaults,
  isCustomized = false,
  memberships = [membership],
  onWrite = () => ({ status: 500 }),
}: ApiOptions = {}) {
  return mockWatchlistApi((request) => {
    if (request.method === "GET") {
      if (request.url === `/api/titles/${titleId}/alert-settings`) {
        return { body: settingsResponse(titleId, overrides, isCustomized) };
      }
      if (request.url === "/api/alerts/preferences") {
        return { body: preferences };
      }
      if (request.url === `/api/titles/${titleId}/watchlist-membership`) {
        return { body: { titleId, memberships } };
      }
      return { status: 404, body: { error: { code: "NOT_FOUND" } } };
    }
    return onWrite(request);
  });
}

describe("TitleAlertSettings", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("ist ohne Login nicht sichtbar und lädt nichts", () => {
    const fetchMock = api();
    const { container } = render(
      <TitleAlertSettings titlePublicId="tv-1399" titleType="tv" loggedIn={false} />,
    );

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("heading", { name: "Benachrichtigungen" })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lädt die Einstellungen einer Serie mit «Standard verwenden» und effektiven Werten", async () => {
    api({
      overrides: { ...defaults, newEpisode: true },
      isCustomized: true,
    });
    render(<TitleAlertSettings titlePublicId="tv-1399" titleType="tv" loggedIn />);

    expect(await screen.findByRole("checkbox", { name: "Alerts für diesen Titel" })).toBeChecked();
    expect(screen.getByLabelText("Neue Staffel")).toHaveValue("default");
    expect(
      within(screen.getByLabelText("Neue Staffel")).getByRole("option", { selected: true }),
    ).toHaveTextContent("Standard verwenden (an)");
    expect(screen.getByLabelText("Neue Episode")).toHaveValue("on");
    expect(
      within(screen.getByLabelText("Neue Episode")).getByRole("option", { name: /^Standard/ }),
    ).toHaveTextContent("Standard verwenden (aus)");
    expect(screen.getByLabelText("Erscheinungstermin")).toHaveValue("default");
    expect(screen.getByText("Erinnerung: Standard verwenden (2 Tage vorher)")).toBeInTheDocument();
    expect(screen.getByTestId("title-alerts-effective")).toHaveTextContent(
      "Neue Staffel an, Neue Episode an, Erscheinungstermin an, Erinnerung 2 Tage vorher",
    );
    expect(screen.getByRole("button", { name: "Auf Standard zurücksetzen" })).toBeInTheDocument();
    expect(screen.queryByText(/in keiner deiner Watchlists/)).not.toBeInTheDocument();
  });

  it("speichert Overrides für eine Serie", async () => {
    const saved: TitleAlertOverrides = {
      enabled: true,
      newSeason: false,
      newEpisode: null,
      releaseDate: null,
      reminderOverride: true,
      reminderDaysBefore: 7,
    };
    const fetchMock = api({
      onWrite: () => ({ body: settingsResponse("tv-1399", saved, true) }),
    });
    render(<TitleAlertSettings titlePublicId="tv-1399" titleType="tv" loggedIn />);

    fireEvent.change(await screen.findByLabelText("Neue Staffel"), { target: { value: "off" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Eigene Erinnerung für diesen Titel" }));
    fireEvent.change(screen.getByLabelText("Erinnerung"), { target: { value: "before" } });
    fireEvent.change(screen.getByLabelText("Tage vorher"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Benachrichtigungen für diesen Titel gespeichert.",
    );
    const put = requestsOf(fetchMock).find((request) => request.method === "PUT");
    expect(put).toEqual({
      method: "PUT",
      url: "/api/titles/tv-1399/alert-settings",
      body: saved,
    });
    expect(screen.getByTestId("title-alerts-effective")).toHaveTextContent(
      "Neue Staffel aus, Neue Episode aus, Erscheinungstermin an, Erinnerung 7 Tage vorher",
    );
    expect(screen.getByRole("button", { name: "Auf Standard zurücksetzen" })).toBeInTheDocument();
  });

  it("schaltet Alerts für den Titel aus", async () => {
    const fetchMock = api({
      onWrite: () => ({
        body: settingsResponse("tv-1399", { ...defaults, enabled: false }, true),
      }),
    });
    render(<TitleAlertSettings titlePublicId="tv-1399" titleType="tv" loggedIn />);

    fireEvent.click(await screen.findByRole("checkbox", { name: "Alerts für diesen Titel" }));
    expect(screen.queryByLabelText("Neue Staffel")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));

    await screen.findByRole("status");
    const put = requestsOf(fetchMock).find((request) => request.method === "PUT");
    expect(put?.body).toEqual({
      enabled: false,
      newSeason: null,
      newEpisode: null,
      releaseDate: null,
      reminderOverride: false,
    });
    expect(screen.getByTestId("title-alerts-effective")).toHaveTextContent(
      "Gespeichert wirksam: keine Alerts",
    );
  });

  it("setzt die Einstellungen per DELETE auf den Standard zurück", async () => {
    const fetchMock = api({
      overrides: { ...defaults, newSeason: false, reminderOverride: true, reminderDaysBefore: 0 },
      isCustomized: true,
      onWrite: () => ({ status: 204 }),
    });
    render(<TitleAlertSettings titlePublicId="tv-1399" titleType="tv" loggedIn />);

    expect(await screen.findByLabelText("Neue Staffel")).toHaveValue("off");
    expect(screen.getByLabelText("Erinnerung")).toHaveValue("same-day");
    fireEvent.click(screen.getByRole("button", { name: "Auf Standard zurücksetzen" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Benachrichtigungen auf den Standard zurückgesetzt.",
    );
    const del = requestsOf(fetchMock).find((request) => request.method === "DELETE");
    expect(del).toEqual({
      method: "DELETE",
      url: "/api/titles/tv-1399/alert-settings",
      body: undefined,
    });
    // Standard ist: keine Alerts für den Titel.
    expect(screen.getByRole("checkbox", { name: "Alerts für diesen Titel" })).not.toBeChecked();
    expect(screen.queryByLabelText("Neue Staffel")).not.toBeInTheDocument();
    expect(screen.getByText("Alerts aus")).toBeInTheDocument();
    expect(screen.getByTestId("title-alerts-effective")).toHaveTextContent("keine Alerts");
    expect(
      screen.queryByRole("button", { name: "Auf Standard zurücksetzen" }),
    ).not.toBeInTheDocument();
  });

  it("zeigt Alerts ohne Titel-Einstellung als aus und schaltet sie ein", async () => {
    const off: TitleAlertOverrides = { ...defaults, enabled: false };
    const fetchMock = api({
      overrides: off,
      onWrite: () => ({ body: settingsResponse("tv-1399", defaults, true) }),
    });
    render(<TitleAlertSettings titlePublicId="tv-1399" titleType="tv" loggedIn />);

    const checkbox = await screen.findByRole("checkbox", { name: "Alerts für diesen Titel" });
    expect(checkbox).not.toBeChecked();
    expect(screen.getByText("Alerts aus")).toBeInTheDocument();
    expect(screen.queryByLabelText("Neue Staffel")).not.toBeInTheDocument();

    fireEvent.click(checkbox);
    expect(screen.getByLabelText("Neue Staffel")).toHaveValue("default");
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));

    await screen.findByRole("status");
    const put = requestsOf(fetchMock).find((request) => request.method === "PUT");
    expect(put?.body).toMatchObject({ enabled: true });
    expect(screen.getByText("Alerts aktiv")).toBeInTheDocument();
  });

  it("zeigt bei Filmen keine Staffel-/Episoden-Schalter und sendet sie nicht", async () => {
    const fetchMock = api({
      titleId: "movie-603",
      onWrite: () => ({
        body: settingsResponse("movie-603", { ...defaults, releaseDate: false }, true),
      }),
    });
    render(<TitleAlertSettings titlePublicId="movie-603" titleType="movie" loggedIn />);

    const releaseDate = await screen.findByLabelText("Erscheinungstermin");
    expect(screen.queryByLabelText("Neue Staffel")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Neue Episode")).not.toBeInTheDocument();
    expect(screen.getByTestId("title-alerts-effective")).not.toHaveTextContent("Staffel");

    fireEvent.change(releaseDate, { target: { value: "off" } });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));

    await screen.findByRole("status");
    const put = requestsOf(fetchMock).find((request) => request.method === "PUT");
    expect(put?.body).toEqual({ enabled: true, releaseDate: false, reminderOverride: false });
  });

  it("weist darauf hin, wenn der Titel in keiner Watchlist ist", async () => {
    api({ memberships: [] });
    render(<TitleAlertSettings titlePublicId="tv-1399" titleType="tv" loggedIn />);

    expect(
      await screen.findByText(
        "Dieser Titel ist in keiner deiner Watchlists. Alerts gibt es nur für Titel in einer Watchlist.",
      ),
    ).toBeInTheDocument();
  });

  it("zeigt Validierungsfehler beim Reminder-Override und sendet nichts", async () => {
    const fetchMock = api();
    render(<TitleAlertSettings titlePublicId="tv-1399" titleType="tv" loggedIn />);

    fireEvent.click(
      await screen.findByRole("checkbox", { name: "Eigene Erinnerung für diesen Titel" }),
    );
    fireEvent.change(screen.getByLabelText("Erinnerung"), { target: { value: "before" } });
    fireEvent.change(screen.getByLabelText("Tage vorher"), { target: { value: "45" } });
    fireEvent.click(screen.getByRole("button", { name: "Speichern" }));

    expect(
      await screen.findByText("Bitte gib eine ganze Zahl von 1 bis 30 Tagen ein."),
    ).toBeInTheDocument();
    expect(requestsOf(fetchMock).some((request) => request.method === "PUT")).toBe(false);
  });

  it("zeigt eine Fehlermeldung, wenn Speichern oder Zurücksetzen fehlschlägt", async () => {
    api({
      isCustomized: true,
      onWrite: (request) =>
        request.method === "PUT"
          ? { status: 400, body: { error: { code: "VALIDATION_ERROR" } } }
          : { status: 503, body: { error: { code: "UNAVAILABLE" } } },
    });
    render(<TitleAlertSettings titlePublicId="tv-1399" titleType="tv" loggedIn />);

    fireEvent.click(await screen.findByRole("button", { name: "Speichern" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Die Eingaben sind ungültig.");

    fireEvent.click(screen.getByRole("button", { name: "Auf Standard zurücksetzen" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Die Benachrichtigungen konnten nicht gespeichert werden.",
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("zeigt einen Fehlerzustand, wenn das Laden fehlschlägt", async () => {
    mockWatchlistApi(() => ({ status: 500, body: { error: { code: "INTERNAL" } } }));
    render(<TitleAlertSettings titlePublicId="tv-1399" titleType="tv" loggedIn />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Die Benachrichtigungen konnten nicht geladen werden.",
    );
    expect(screen.queryByRole("button", { name: "Speichern" })).not.toBeInTheDocument();
  });

  it("blendet den Bereich bei abgelaufener Session aus", async () => {
    mockWatchlistApi(() => ({ status: 401, body: { error: { code: "UNAUTHENTICATED" } } }));
    const { container } = render(
      <TitleAlertSettings titlePublicId="tv-1399" titleType="tv" loggedIn />,
    );

    expect(screen.getByRole("status")).toHaveTextContent("Benachrichtigungen werden geladen");
    await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});
