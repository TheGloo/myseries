import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { movieFixture, seriesFixture } from "@/test/api-mock";
import { type MockRequest, mockWatchlistApi, requestsOf } from "@/test/watchlist-mock";

import { SeasonList } from "./SeasonList";
import { TitleDetail } from "./TitleDetail";

const series = seriesFixture;
const seasons = series.seasons ?? [];
const PROGRESS_URL = "/api/me/progress/titles/tv-1399";

/** API-Mock: GET liefert `watched`, alle anderen Anfragen gehen an `onWrite` (Default 204). */
function api(
  watched: string[],
  onWrite: (request: MockRequest) => { status?: number; body?: unknown } = () => ({
    status: 204,
  }),
) {
  return mockWatchlistApi((request) => {
    if (request.method === "GET" && request.url === PROGRESS_URL) {
      return { body: { watchedEpisodeIds: watched } };
    }
    return onWrite(request);
  });
}

function renderSeasons(loggedIn = true) {
  render(<SeasonList titlePublicId="tv-1399" seasons={seasons} loggedIn={loggedIn} />);
}

function seasonElement(index: number): HTMLElement {
  return document.querySelectorAll("details")[index] as HTMLElement;
}

function writes(fetchMock: ReturnType<typeof vi.fn>) {
  return requestsOf(fetchMock)
    .filter((request) => request.method !== "GET")
    .map((request) => `${request.method} ${request.url}`);
}

describe("SeasonList mit Episodenfortschritt", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt den initialen Fortschritt mit Checkboxen und x/y gesehen", async () => {
    const fetchMock = api(["ep-1-1"]);
    renderSeasons();

    const first = await screen.findByRole("checkbox", { name: "Episode 1: Der Winter naht" });
    expect(first).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Episode 2: Der Königsweg" })).not.toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Episode 1: Der Norden vergisst nicht" }),
    ).not.toBeChecked();
    expect(seasonElement(0).querySelector("summary")).toHaveTextContent(
      "Staffel 1 (2 Episoden) – 1/2 gesehen",
    );
    expect(seasonElement(1).querySelector("summary")).toHaveTextContent("0/1 gesehen");
    expect(
      within(seasonElement(0)).getByRole("button", { name: /^Staffel gesehen/ }),
    ).toBeInTheDocument();
    expect(requestsOf(fetchMock).map((request) => request.url)).toEqual([PROGRESS_URL]);
  });

  it("markiert eine Episode per PUT und entfernt sie per DELETE", async () => {
    const fetchMock = api([]);
    renderSeasons();

    const checkbox = await screen.findByRole("checkbox", { name: "Episode 2: Der Königsweg" });
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(seasonElement(0).querySelector("summary")).toHaveTextContent("1/2 gesehen");
    await waitFor(() => expect(checkbox).toBeEnabled());

    fireEvent.click(checkbox);
    expect(checkbox).not.toBeChecked();
    await waitFor(() => expect(checkbox).toBeEnabled());

    expect(writes(fetchMock)).toEqual([
      "PUT /api/me/progress/episodes/ep-1-2",
      "DELETE /api/me/progress/episodes/ep-1-2",
    ]);
    const put = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(put.headers).toMatchObject({ "content-type": "application/json" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("markiert per Staffel-Aktion alle Episoden und setzt die Staffel zurück", async () => {
    const fetchMock = api(["ep-1-1"]);
    renderSeasons();

    const season = seasonElement(0);
    fireEvent.click(await within(season).findByRole("button", { name: /^Staffel gesehen/ }));

    expect(
      within(season).getByRole("checkbox", { name: "Episode 1: Der Winter naht" }),
    ).toBeChecked();
    expect(
      within(season).getByRole("checkbox", { name: "Episode 2: Der Königsweg" }),
    ).toBeChecked();
    expect(season.querySelector("summary")).toHaveTextContent("2/2 gesehen");
    // Andere Staffeln bleiben unverändert.
    expect(seasonElement(1).querySelector("summary")).toHaveTextContent("0/1 gesehen");

    const reset = await within(season).findByRole("button", { name: /^Staffel zurücksetzen/ });
    await waitFor(() => expect(reset).toBeEnabled());
    fireEvent.click(reset);
    expect(season.querySelector("summary")).toHaveTextContent("0/2 gesehen");
    await waitFor(() =>
      expect(within(season).getByRole("button", { name: /^Staffel gesehen/ })).toBeEnabled(),
    );

    expect(writes(fetchMock)).toEqual([
      "PUT /api/me/progress/titles/tv-1399/seasons/1",
      "DELETE /api/me/progress/titles/tv-1399/seasons/1",
    ]);
  });

  it("setzt eine Episode bei Fehler zurück und zeigt eine Meldung", async () => {
    api(["ep-1-1"], () => ({ status: 500, body: { error: { code: "INTERNAL_ERROR" } } }));
    renderSeasons();

    const checkbox = await screen.findByRole("checkbox", { name: "Episode 1: Der Winter naht" });
    fireEvent.click(checkbox);
    expect(checkbox).not.toBeChecked();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Der Fortschritt konnte nicht gespeichert werden.",
    );
    expect(checkbox).toBeChecked();
    expect(checkbox).toBeEnabled();
    expect(seasonElement(0).querySelector("summary")).toHaveTextContent("1/2 gesehen");
  });

  it("setzt die Staffel-Aktion bei Fehler auf den vorherigen Stand zurück", async () => {
    api(["ep-1-1"], () => ({ status: 404, body: { error: { code: "NOT_FOUND" } } }));
    renderSeasons();

    const season = seasonElement(0);
    fireEvent.click(await within(season).findByRole("button", { name: /^Staffel gesehen/ }));
    expect(season.querySelector("summary")).toHaveTextContent("2/2 gesehen");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Die Episode oder Staffel wurde nicht gefunden.",
    );
    expect(season.querySelector("summary")).toHaveTextContent("1/2 gesehen");
    expect(
      within(season).getByRole("checkbox", { name: "Episode 1: Der Winter naht" }),
    ).toBeChecked();
    expect(
      within(season).getByRole("checkbox", { name: "Episode 2: Der Königsweg" }),
    ).not.toBeChecked();
  });

  it("zeigt anonym keine Checkboxen und ruft die API nicht auf", () => {
    const fetchMock = api([]);
    renderSeasons(false);

    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Staffel/ })).not.toBeInTheDocument();
    expect(seasonElement(0).querySelector("summary")).not.toHaveTextContent("gesehen");
    expect(within(seasonElement(0)).getAllByRole("listitem")).toHaveLength(2);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("zeigt bei abgelaufener Sitzung keine Checkboxen", async () => {
    mockWatchlistApi(() => ({ status: 401, body: { error: { code: "UNAUTHENTICATED" } } }));
    renderSeasons();

    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("meldet einen Ladefehler und zeigt die Episoden ohne Checkboxen", async () => {
    mockWatchlistApi(() => ({ status: 500, body: { error: { code: "INTERNAL_ERROR" } } }));
    renderSeasons();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Dein Fortschritt konnte nicht geladen werden.",
    );
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(seasonElement(0)).getAllByRole("listitem")).toHaveLength(2);
  });

  it("zeigt pro Staffel einen Fortschrittsbalken, der sich nach dem Markieren aktualisiert", async () => {
    api(["ep-1-1"]);
    renderSeasons();

    const progress = (await screen.findByRole("progressbar", {
      name: "Fortschritt Staffel 1",
    })) as HTMLProgressElement;
    expect(progress.tagName).toBe("PROGRESS");
    expect(progress.value).toBe(1);
    expect(progress.max).toBe(2);
    expect(progress).toHaveAttribute("aria-valuetext", "1 von 2 Episoden gesehen");
    const second = screen.getByRole("progressbar", { name: "Fortschritt Staffel 2" });
    expect((second as HTMLProgressElement).value).toBe(0);
    expect((second as HTMLProgressElement).max).toBe(1);

    const checkbox = screen.getByRole("checkbox", { name: "Episode 2: Der Königsweg" });
    fireEvent.click(checkbox);
    expect(progress.value).toBe(2);
    expect(progress).toHaveAttribute("aria-valuetext", "2 von 2 Episoden gesehen");
    await waitFor(() => expect(checkbox).toBeEnabled());
  });

  it("zeigt anonym keinen Fortschrittsbalken", () => {
    api([]);
    renderSeasons(false);

    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("macht das Episodenlabel klickbar", async () => {
    api([]);
    renderSeasons();

    const checkbox = await screen.findByRole("checkbox", { name: "Episode 1: Der Winter naht" });
    fireEvent.click(screen.getByText("Der Winter naht"));
    expect(checkbox).toBeChecked();
    await waitFor(() => expect(checkbox).toBeEnabled());
  });
});

describe("SeasonList Aufklappen", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("klappt Staffeln über natives details/summary auf und zu", () => {
    api([]);
    renderSeasons(false);

    const season = seasonElement(0) as HTMLDetailsElement;
    const summary = season.querySelector("summary");
    expect(summary).not.toBeNull();
    expect(summary?.parentElement).toBe(season);
    expect(season.open).toBe(false);

    fireEvent.click(summary as HTMLElement);
    expect(season.open).toBe(true);
    fireEvent.click(summary as HTMLElement);
    expect(season.open).toBe(false);
  });

  it("ist per Tastatur erreichbar (summary ohne negativen tabIndex fokussierbar)", () => {
    api([]);
    renderSeasons(false);

    const summary = seasonElement(0).querySelector("summary") as HTMLElement;
    expect(summary).not.toHaveAttribute("tabindex", "-1");
    summary.focus();
    expect(summary).toHaveFocus();
  });
});

describe("TitleDetail mit Episodenfortschritt", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt bei Filmen auch eingeloggt keine Checkboxen", () => {
    const fetchMock = api([]);
    render(<TitleDetail title={movieFixture} loggedIn />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("The Matrix");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("zeigt bei Serien eingeloggt die Checkboxen", async () => {
    const fetchMock = api(["ep-2-1"]);
    render(<TitleDetail title={series} loggedIn />);

    expect(
      await screen.findByRole("checkbox", { name: "Episode 1: Der Norden vergisst nicht" }),
    ).toBeChecked();
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    // Fortschritt wird mit der öffentlichen ID geladen, nicht mit der internen.
    expect(series.id).not.toBe(series.publicId);
    const urls = requestsOf(fetchMock).map((request) => request.url);
    expect(urls).toEqual([PROGRESS_URL]);
  });

  it("markiert eine Staffel über die öffentliche ID als gesehen", async () => {
    const fetchMock = api([]);
    render(<TitleDetail title={series} loggedIn />);

    const first = await screen.findByRole("checkbox", { name: "Episode 1: Der Winter naht" });
    expect(first).not.toBeChecked();
    fireEvent.click(within(seasonElement(0)).getByRole("button", { name: /^Staffel gesehen/ }));

    await waitFor(() => expect(writes(fetchMock)).toEqual([`PUT ${PROGRESS_URL}/seasons/1`]));
    expect(requestsOf(fetchMock).some((request) => request.url.includes(series.id))).toBe(false);
  });
});
