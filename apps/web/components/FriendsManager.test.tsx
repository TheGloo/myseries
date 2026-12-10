import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Friend, FriendRequest, SearchUser } from "@/lib/friends";

import { FriendsManager } from "./FriendsManager";

const friend: Friend = {
  id: "u2",
  username: "bruno",
  displayName: "Bruno Beispiel",
  avatarUrl: null,
  since: "2026-12-01T10:00:00.000Z",
};

const incoming: FriendRequest = {
  id: "r1",
  user: { id: "u3", username: "carla", displayName: "Carla Content", avatarUrl: null },
  createdAt: "2026-12-02T10:00:00.000Z",
};

const outgoing: FriendRequest = {
  id: "r2",
  user: { id: "u4", username: "dario", displayName: "Dario Demo", avatarUrl: null },
  createdAt: "2026-12-03T10:00:00.000Z",
};

const searchUsers: SearchUser[] = [
  { id: "u5", username: "emma", displayName: "Emma Neu", avatarUrl: null, relation: "none" },
  { id: "u4", username: "dario", displayName: "Dario Demo", avatarUrl: null, relation: "outgoing" },
  {
    id: "u3",
    username: "carla",
    displayName: "Carla Content",
    avatarUrl: null,
    relation: "incoming",
  },
  {
    id: "u2",
    username: "bruno",
    displayName: "Bruno Beispiel",
    avatarUrl: null,
    relation: "friends",
  },
];

type Reply = { status: number; body?: unknown };
type Override = (method: string, url: string) => Reply | undefined;

/** Fetch-Mock mit Standardantworten je Endpunkt; `override` kann einzelne Antworten ersetzen. */
function mockApi(override?: Override) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const reply: Reply =
      override?.(method, url) ??
      (method === "GET" && url === "/api/friends"
        ? { status: 200, body: { friends: [friend] } }
        : method === "GET" && url === "/api/friends/requests"
          ? { status: 200, body: { incoming: [incoming], outgoing: [outgoing] } }
          : method === "GET" && url.startsWith("/api/users/search")
            ? { status: 200, body: { users: searchUsers } }
            : method === "DELETE"
              ? { status: 204 }
              : { status: 200, body: { request: {} } });
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function calls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url: url as string,
    method: (init as RequestInit | undefined)?.method ?? "GET",
    init: init as RequestInit,
  }));
}

function mutations(fetchMock: ReturnType<typeof vi.fn>) {
  return calls(fetchMock).filter((call) => call.method !== "GET");
}

function item(name: string): HTMLElement {
  const element = screen.getByText(name).closest("li");
  if (!element) {
    throw new Error(`Kein Listeneintrag für ${name}`);
  }
  return element;
}

async function renderLoaded() {
  render(<FriendsManager />);
  await screen.findByText("Bruno Beispiel");
}

describe("FriendsManager", () => {
  beforeEach(() => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("zeigt Freunde sowie eingehende und ausgehende Anfragen", async () => {
    mockApi();
    await renderLoaded();

    const friendsList = screen.getByRole("list", { name: "Deine Freunde" });
    expect(within(friendsList).getByRole("link", { name: "Bruno Beispiel" })).toHaveAttribute(
      "href",
      "/u/bruno",
    );
    expect(within(friendsList).getByRole("button", { name: "Entfernen" })).toBeInTheDocument();

    const incomingList = screen.getByRole("list", { name: "Eingehend" });
    expect(within(incomingList).getByText("Carla Content")).toBeInTheDocument();
    expect(within(incomingList).getByRole("button", { name: "Annehmen" })).toBeInTheDocument();
    expect(within(incomingList).getByRole("button", { name: "Ablehnen" })).toBeInTheDocument();

    const outgoingList = screen.getByRole("list", { name: "Ausgehend" });
    expect(within(outgoingList).getByText("Dario Demo")).toBeInTheDocument();
    expect(within(outgoingList).getByRole("button", { name: "Zurückziehen" })).toBeInTheDocument();
  });

  it("zeigt leere Zustände", async () => {
    mockApi((method, url) =>
      url === "/api/friends"
        ? { status: 200, body: { friends: [] } }
        : url === "/api/friends/requests"
          ? { status: 200, body: { incoming: [], outgoing: [] } }
          : undefined,
    );
    render(<FriendsManager />);
    expect(await screen.findByText(/Du hast noch keine Freunde/)).toBeInTheDocument();
    expect(screen.getByText("Keine eingehenden Anfragen.")).toBeInTheDocument();
    expect(screen.getByText("Keine ausgehenden Anfragen.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Deine Freunde" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Annehmen" })).not.toBeInTheDocument();
  });

  it("hebt offene Anfragen mit Anzahl hervor und zeigt Annehmen und Ablehnen", async () => {
    mockApi();
    await renderLoaded();

    const heading = screen.getByRole("heading", { level: 2, name: /Offene Anfragen/ });
    expect(heading).toHaveTextContent("Offene Anfragen1 eingehend");
    const row = within(item("Carla Content"));
    expect(row.getByText("@carla")).toBeInTheDocument();
    expect(row.getByRole("link", { name: "Carla Content" })).toHaveAttribute("href", "/u/carla");
    expect(row.getByRole("button", { name: "Annehmen" })).toBeEnabled();
    expect(row.getByRole("button", { name: "Ablehnen" })).toBeEnabled();
    // Avatar ohne Bild: Initialen, für Screenreader verborgen.
    expect(row.getByText("CC")).toHaveAttribute("aria-hidden", "true");
  });

  it("zeigt die Freunde zuoberst, darunter offene Anfragen und zuletzt die Suche", async () => {
    mockApi();
    await renderLoaded();

    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual([
      "Deine Freunde1 Freund",
      "Offene Anfragen1 eingehend",
      "Freunde finden",
    ]);
    expect(screen.getByRole("link", { name: "1 offene Anfrage" })).toHaveAttribute(
      "href",
      "#offene-anfragen",
    );
  });

  it("verweist im leeren Zustand auf die Suche und zeigt keinen Anfragen-Link", async () => {
    mockApi((method, url) =>
      url === "/api/friends"
        ? { status: 200, body: { friends: [] } }
        : url === "/api/friends/requests"
          ? { status: 200, body: { incoming: [], outgoing: [] } }
          : undefined,
    );
    render(<FriendsManager />);
    await screen.findByText(/Du hast noch keine Freunde/);

    expect(screen.getByRole("link", { name: "«Freunde finden»" })).toHaveAttribute(
      "href",
      "#freunde-suchen",
    );
    expect(screen.queryByRole("link", { name: /offene Anfrage/ })).not.toBeInTheDocument();
  });

  it("zeigt einen leeren Zustand, wenn die Suche nichts findet", async () => {
    mockApi((method, url) =>
      method === "GET" && url.startsWith("/api/users/search")
        ? { status: 200, body: { users: [] } }
        : undefined,
    );
    await renderLoaded();
    fireEvent.change(screen.getByLabelText("Benutzername"), { target: { value: "zz" } });

    expect(await screen.findByText("Keine Benutzer gefunden.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Suchergebnisse" })).not.toBeInTheDocument();
  });

  it("entfernt einen Freund nach Bestätigung per DELETE /api/friends/:userId und lädt neu", async () => {
    const fetchMock = mockApi();
    await renderLoaded();
    const loadsBefore = calls(fetchMock).filter((c) => c.url === "/api/friends").length;

    fireEvent.click(within(item("Bruno Beispiel")).getByRole("button", { name: "Entfernen" }));

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("Bruno Beispiel wurde entfernt.");
    // Rückmeldung erscheint im Bereich der Aktion.
    expect(screen.getByRole("region", { name: "Deine Freunde" })).toContainElement(status);
    expect(window.confirm).toHaveBeenCalled();
    const [call] = mutations(fetchMock);
    expect(call).toMatchObject({ method: "DELETE", url: "/api/friends/u2" });
    expect(new Headers(call?.init.headers).get("content-type")).toBe("application/json");
    expect(calls(fetchMock).filter((c) => c.url === "/api/friends").length).toBe(loadsBefore + 1);
  });

  it("entfernt nichts, wenn die Bestätigung abgebrochen wird", async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    const fetchMock = mockApi();
    await renderLoaded();

    fireEvent.click(within(item("Bruno Beispiel")).getByRole("button", { name: "Entfernen" }));

    expect(mutations(fetchMock)).toHaveLength(0);
  });

  it("nimmt eine Anfrage per POST …/accept mit Body {} an", async () => {
    const fetchMock = mockApi();
    await renderLoaded();

    fireEvent.click(within(item("Carla Content")).getByRole("button", { name: "Annehmen" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Du bist jetzt mit Carla Content befreundet.",
    );
    const [call] = mutations(fetchMock);
    expect(call).toMatchObject({ method: "POST", url: "/api/friends/requests/r1/accept" });
    expect(call?.init.body).toBe("{}");
    expect(new Headers(call?.init.headers).get("content-type")).toBe("application/json");
  });

  it("lehnt eine Anfrage per POST …/decline mit Body {} ab", async () => {
    const fetchMock = mockApi();
    await renderLoaded();

    fireEvent.click(within(item("Carla Content")).getByRole("button", { name: "Ablehnen" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Anfrage von Carla Content abgelehnt.",
    );
    const [call] = mutations(fetchMock);
    expect(call).toMatchObject({ method: "POST", url: "/api/friends/requests/r1/decline" });
    expect(call?.init.body).toBe("{}");
    expect(new Headers(call?.init.headers).get("content-type")).toBe("application/json");
  });

  it("zieht eine ausgehende Anfrage per DELETE /api/friends/requests/:id zurück", async () => {
    const fetchMock = mockApi();
    await renderLoaded();

    fireEvent.click(within(item("Dario Demo")).getByRole("button", { name: "Zurückziehen" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Anfrage an Dario Demo zurückgezogen.",
    );
    expect(mutations(fetchMock)[0]).toMatchObject({
      method: "DELETE",
      url: "/api/friends/requests/r2",
    });
  });

  it("zeigt eine deutsche Fehlermeldung bei 404 und lädt die Listen trotzdem neu", async () => {
    const fetchMock = mockApi((method) =>
      method === "DELETE"
        ? { status: 404, body: { error: { code: "REQUEST_NOT_FOUND", message: "x" } } }
        : undefined,
    );
    await renderLoaded();
    const loadsBefore = calls(fetchMock).filter((c) => c.url === "/api/friends/requests").length;

    fireEvent.click(within(item("Dario Demo")).getByRole("button", { name: "Zurückziehen" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Diese Anfrage existiert nicht mehr.",
    );
    await waitFor(() =>
      expect(calls(fetchMock).filter((c) => c.url === "/api/friends/requests").length).toBe(
        loadsBefore + 1,
      ),
    );
  });

  it("zeigt eine Fehlermeldung, wenn die Listen nicht geladen werden können", async () => {
    mockApi((method, url) => (url === "/api/friends" ? { status: 500 } : undefined));
    render(<FriendsManager />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Freunde und Anfragen konnten nicht geladen werden.",
    );
  });

  describe("Suche", () => {
    function type(value: string) {
      fireEvent.change(screen.getByLabelText("Benutzername"), { target: { value } });
    }

    function searchCalls(fetchMock: ReturnType<typeof vi.fn>) {
      return calls(fetchMock).filter((c) => c.url.startsWith("/api/users/search"));
    }

    it("sucht erst ab 2 Zeichen und entprellt die Eingabe", async () => {
      const fetchMock = mockApi();
      await renderLoaded();
      vi.useFakeTimers();

      type("e");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(searchCalls(fetchMock)).toHaveLength(0);

      type("em");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });
      type("emm");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(299);
      });
      expect(searchCalls(fetchMock)).toHaveLength(0);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      const found = searchCalls(fetchMock);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ method: "GET", url: "/api/users/search?q=emm" });
    });

    it("zeigt je relation den passenden Button-Zustand", async () => {
      mockApi();
      await renderLoaded();
      type("an");

      const results = await screen.findByRole("list", { name: "Suchergebnisse" });
      const row = (name: string) => {
        const element = within(results).getByText(name).closest("li");
        if (!element) throw new Error(name);
        return within(element);
      };
      expect(row("Emma Neu").getByRole("button", { name: "Anfrage senden" })).toBeEnabled();
      expect(row("Dario Demo").getByRole("button", { name: "Angefragt" })).toBeDisabled();
      expect(row("Carla Content").getByRole("button", { name: "Annehmen" })).toBeEnabled();
      expect(row("Bruno Beispiel").getByRole("button", { name: "Befreundet" })).toBeDisabled();
    });

    it("sendet eine Anfrage per POST /api/friends/requests und aktualisiert die Suche", async () => {
      const fetchMock = mockApi();
      await renderLoaded();
      type("em");
      const results = await screen.findByRole("list", { name: "Suchergebnisse" });

      fireEvent.click(within(results).getByRole("button", { name: "Anfrage senden" }));

      const status = await screen.findByRole("status");
      expect(status).toHaveTextContent("Anfrage an Emma Neu gesendet.");
      // Die Suche steht zuunterst: Rückmeldung direkt dort, nicht oben auf der Seite.
      expect(screen.getByRole("region", { name: "Freunde finden" })).toContainElement(status);
      const [call] = mutations(fetchMock);
      expect(call).toMatchObject({ method: "POST", url: "/api/friends/requests" });
      expect(JSON.parse(call?.init.body as string)).toEqual({ username: "emma" });
      await waitFor(() => expect(searchCalls(fetchMock)).toHaveLength(2));
    });

    it("nimmt eine eingehende Anfrage aus der Suche per POST …/accept an", async () => {
      const fetchMock = mockApi();
      await renderLoaded();
      type("ca");
      const results = await screen.findByRole("list", { name: "Suchergebnisse" });

      fireEvent.click(within(results).getByRole("button", { name: "Annehmen" }));

      await screen.findByRole("status");
      expect(mutations(fetchMock)[0]).toMatchObject({
        method: "POST",
        url: "/api/friends/requests/r1/accept",
      });
    });

    it("zeigt bei 409 eine deutsche Fehlermeldung", async () => {
      mockApi((method, url) =>
        method === "POST" && url === "/api/friends/requests"
          ? { status: 409, body: { error: { code: "REQUEST_EXISTS", message: "x" } } }
          : undefined,
      );
      await renderLoaded();
      type("em");
      const results = await screen.findByRole("list", { name: "Suchergebnisse" });

      fireEvent.click(within(results).getByRole("button", { name: "Anfrage senden" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        /bereits eine Freundschaft oder eine offene Anfrage/,
      );
    });

    it("zeigt bei 429 eine deutsche Fehlermeldung", async () => {
      mockApi((method, url) =>
        method === "GET" && url.startsWith("/api/users/search")
          ? { status: 429, body: { error: { code: "RATE_LIMITED", message: "x" } } }
          : undefined,
      );
      await renderLoaded();
      type("em");

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Zu viele Versuche. Bitte warte einen Moment und versuche es später erneut.",
      );
    });

    it("meldet zu viele offene Anfragen (429 TOO_MANY_PENDING_REQUESTS)", async () => {
      mockApi((method, url) =>
        method === "POST" && url === "/api/friends/requests"
          ? { status: 429, body: { error: { code: "TOO_MANY_PENDING_REQUESTS", message: "x" } } }
          : undefined,
      );
      await renderLoaded();
      type("em");
      const results = await screen.findByRole("list", { name: "Suchergebnisse" });

      fireEvent.click(within(results).getByRole("button", { name: "Anfrage senden" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(/zu viele offene Anfragen/);
    });
  });
});
