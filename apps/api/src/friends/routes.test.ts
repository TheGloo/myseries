import { getPrisma } from "@myseries/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { MAX_PENDING_OUTGOING } from "./routes.js";
import { friendshipPair } from "./visibility.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

let app: FastifyInstance;

interface TestUser {
  id: string;
  username: string;
  session: string;
}

function cookies(token?: string): Record<string, string> {
  return token === undefined ? {} : { [SESSION_COOKIE_NAME]: token };
}

function send(
  method: "POST" | "DELETE",
  url: string,
  token?: string,
  payload?: unknown,
  origin = WEB_URL,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method,
    url,
    headers: { origin, "content-type": "application/json" },
    payload: payload === undefined ? "" : JSON.stringify(payload),
    cookies: cookies(token),
  });
}

function get(url: string, token?: string): Promise<LightMyRequestResponse> {
  return app.inject({ method: "GET", url, cookies: cookies(token) });
}

async function register(username: string): Promise<TestUser> {
  const response = await app.inject({
    method: "POST",
    url: "/auth/register",
    headers: { origin: WEB_URL, "content-type": "application/json" },
    payload: JSON.stringify({
      email: `${username}@example.com`,
      username,
      password: "sehr-geheimes-passwort",
    }),
  });
  expect(response.statusCode).toBe(201);
  const session = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)?.value;
  expect(session).toBeDefined();
  const { user } = response.json<{ user: { id: string } }>();
  return { id: user.id, username, session: session ?? "" };
}

/** Legt einen User direkt in der DB an (ohne Session, ohne Registrierungs-Rate-Limit). */
async function createUser(username: string, extra: { profileVisibility?: "NOBODY" } = {}) {
  return prisma.user.create({
    data: {
      email: `${username}@example.com`,
      username,
      displayName: username,
      passwordHash: "x",
      ...extra,
    },
  });
}

function requestFriend(from: TestUser, username: string) {
  return send("POST", "/friends/requests", from.session, { username });
}

async function pendingIdFor(user: TestUser): Promise<string> {
  const response = await get("/friends/requests", user.session);
  expect(response.statusCode).toBe(200);
  const body = response.json<{ incoming: { id: string }[]; outgoing: { id: string }[] }>();
  const id = body.incoming[0]?.id ?? body.outgoing[0]?.id;
  expect(id).toBeDefined();
  return id ?? "";
}

function friendsOf(user: TestUser) {
  return get("/friends", user.session).then(
    (response) => response.json<{ friends: { id: string }[] }>().friends,
  );
}

describe.skipIf(!dbReady)("Friends-API (mit Test-DB)", () => {
  let alice: TestUser;
  let bob: TestUser;
  let carol: TestUser;

  beforeEach(async () => {
    await resetDatabase();
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
    alice = await register("alice");
    bob = await register("bob");
    carol = await register("carol");
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("senden → annehmen → Freundesliste bei beiden → entfernen → beide Listen leer", async () => {
    const created = await requestFriend(alice, "Bob");
    expect(created.statusCode).toBe(201);
    const { request } = created.json<{ request: { id: string; status: string } }>();
    expect(request.status).toBe("PENDING");

    const aliceRequests = (await get("/friends/requests", alice.session)).json();
    expect(aliceRequests.incoming).toEqual([]);
    expect(aliceRequests.outgoing).toEqual([
      {
        id: request.id,
        user: { id: bob.id, username: "bob", displayName: "bob", avatarUrl: null },
        createdAt: expect.any(String),
      },
    ]);
    const bobRequests = (await get("/friends/requests", bob.session)).json();
    expect(bobRequests.outgoing).toEqual([]);
    expect(bobRequests.incoming).toHaveLength(1);
    expect(bobRequests.incoming[0].user.id).toBe(alice.id);

    const accepted = await send("POST", `/friends/requests/${request.id}/accept`, bob.session);
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().request.status).toBe("ACCEPTED");

    const aliceFriends = (await get("/friends", alice.session)).json();
    expect(aliceFriends).toEqual({
      friends: [
        {
          id: bob.id,
          username: "bob",
          displayName: "bob",
          avatarUrl: null,
          since: expect.any(String),
        },
      ],
    });
    expect((await friendsOf(bob)).map((f) => f.id)).toEqual([alice.id]);
    expect((await get("/friends/requests", bob.session)).json()).toEqual({
      incoming: [],
      outgoing: [],
    });

    const removed = await send("DELETE", `/friends/${alice.id}`, bob.session);
    expect(removed.statusCode).toBe(204);
    expect(await friendsOf(alice)).toEqual([]);
    expect(await friendsOf(bob)).toEqual([]);

    const again = await send("DELETE", `/friends/${alice.id}`, bob.session);
    expect(again.statusCode).toBe(404);
    expect(again.json().error.code).toBe("FRIEND_NOT_FOUND");
  });

  it("Ablehnen entfernt die Anfrage; Ablehnender darf danach anfragen, Absender nicht", async () => {
    await requestFriend(alice, "bob");
    const id = await pendingIdFor(bob);

    const declined = await send("POST", `/friends/requests/${id}/decline`, bob.session);
    expect(declined.statusCode).toBe(200);
    expect(declined.json().request.status).toBe("DECLINED");
    expect((await get("/friends/requests", alice.session)).json().outgoing).toEqual([]);
    expect(await friendsOf(alice)).toEqual([]);

    // Ursprünglicher Absender: erst nach 30 Tagen.
    const tooEarly = await requestFriend(alice, "bob");
    expect(tooEarly.statusCode).toBe(409);
    expect(tooEarly.json().error.code).toBe("REQUEST_EXISTS");

    // Der Ablehnende darf jederzeit, mit neuer Richtung.
    const reverse = await requestFriend(bob, "alice");
    expect(reverse.statusCode).toBe(201);
    expect(reverse.json().request).toMatchObject({ id, status: "PENDING", user: { id: alice.id } });
    expect((await get("/friends/requests", alice.session)).json().incoming).toHaveLength(1);
  });

  it("ursprünglicher Absender darf 30 Tage nach der Ablehnung erneut anfragen", async () => {
    await requestFriend(alice, "bob");
    const id = await pendingIdFor(bob);
    await send("POST", `/friends/requests/${id}/decline`, bob.session);
    await prisma.friendship.update({
      where: { id },
      data: { respondedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000) },
    });

    const response = await requestFriend(alice, "bob");
    expect(response.statusCode).toBe(201);
    expect(response.json().request).toMatchObject({ status: "PENDING", user: { id: bob.id } });
  });

  it("Zurückziehen löscht die eigene offene Anfrage", async () => {
    await requestFriend(alice, "bob");
    const id = await pendingIdFor(alice);

    // Der Empfänger kann nicht zurückziehen.
    expect((await send("DELETE", `/friends/requests/${id}`, bob.session)).statusCode).toBe(404);

    const withdrawn = await send("DELETE", `/friends/requests/${id}`, alice.session);
    expect(withdrawn.statusCode).toBe(204);
    expect((await get("/friends/requests", bob.session)).json().incoming).toEqual([]);
    expect((await send("DELETE", `/friends/requests/${id}`, alice.session)).statusCode).toBe(404);

    // Danach ist eine neue Anfrage möglich.
    expect((await requestFriend(alice, "bob")).statusCode).toBe(201);
  });

  it("Doppelanfrage und Duplikat bei Freundschaft sind 409, Gegenanfrage wird angenommen", async () => {
    expect((await requestFriend(alice, "bob")).statusCode).toBe(201);

    const duplicate = await requestFriend(alice, "bob");
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toEqual({
      error: { code: "REQUEST_EXISTS", message: expect.any(String) },
    });

    const counter = await requestFriend(bob, "alice");
    expect(counter.statusCode).toBe(200);
    expect(counter.json().request).toMatchObject({ status: "ACCEPTED", user: { id: alice.id } });
    expect((await friendsOf(alice)).map((f) => f.id)).toEqual([bob.id]);

    // Bestehende Freundschaft: in beide Richtungen 409.
    expect((await requestFriend(alice, "bob")).statusCode).toBe(409);
    expect((await requestFriend(bob, "alice")).statusCode).toBe(409);
  });

  it("Anfrage an sich selbst 400, unbekannter User 404, ungültiger Body 400", async () => {
    const self = await requestFriend(alice, "alice");
    expect(self.statusCode).toBe(400);
    expect(self.json().error.code).toBe("CANNOT_REQUEST_SELF");

    const unknown = await requestFriend(alice, "niemand");
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error.code).toBe("USER_NOT_FOUND");

    const invalid = await send("POST", "/friends/requests", alice.session, {});
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.code).toBe("VALIDATION_ERROR");
  });

  it("Dritter kann fremde Anfrage weder annehmen, ablehnen noch zurückziehen (404)", async () => {
    await requestFriend(alice, "bob");
    const id = await pendingIdFor(bob);

    for (const response of [
      await send("POST", `/friends/requests/${id}/accept`, carol.session),
      await send("POST", `/friends/requests/${id}/decline`, carol.session),
      await send("DELETE", `/friends/requests/${id}`, carol.session),
      // Der Absender selbst kann seine Anfrage nicht annehmen.
      await send("POST", `/friends/requests/${id}/accept`, alice.session),
    ]) {
      expect(response.statusCode).toBe(404);
      expect(response.json().error.code).toBe("REQUEST_NOT_FOUND");
    }
    expect(
      (await send("POST", "/friends/requests/gibtsnicht/accept", bob.session)).statusCode,
    ).toBe(404);

    // Die Anfrage ist unverändert offen.
    expect((await get("/friends/requests", bob.session)).json().incoming).toHaveLength(1);
    // Freundschaft eines anderen Paars kann ein Dritter nicht entfernen.
    await send("POST", `/friends/requests/${id}/accept`, bob.session);
    expect((await send("DELETE", `/friends/${bob.id}`, carol.session)).statusCode).toBe(404);
    expect((await friendsOf(alice)).map((f) => f.id)).toEqual([bob.id]);
  });

  it("Suche liefert nur die spezifizierten Felder samt Beziehung, ohne E-Mail und ohne sich selbst", async () => {
    await createUser("bobby");
    await requestFriend(alice, "bob"); // outgoing
    await requestFriend(carol, "alice"); // incoming (für alice)

    const response = await get("/users/search?q=BO", alice.session);
    expect(response.statusCode).toBe(200);
    const { users } = response.json<{ users: Record<string, unknown>[] }>();
    expect(users).toEqual([
      { id: bob.id, username: "bob", displayName: "bob", avatarUrl: null, relation: "outgoing" },
      {
        id: expect.any(String),
        username: "bobby",
        displayName: "bobby",
        avatarUrl: null,
        relation: "none",
      },
    ]);
    expect(response.body).not.toContain("@example.com");

    const incoming = (await get("/users/search?q=car", alice.session)).json().users;
    expect(incoming).toEqual([expect.objectContaining({ id: carol.id, relation: "incoming" })]);

    await send("POST", `/friends/requests/${await pendingIdFor(bob)}/accept`, bob.session);
    const friends = (await get("/users/search?q=bob", alice.session)).json().users;
    expect(friends[0]).toMatchObject({ id: bob.id, relation: "friends" });

    const self = (await get("/users/search?q=ali", alice.session)).json().users;
    expect(self).toEqual([]);
  });

  it("Suche: NOBODY-User nur bei exaktem Namen, q-Länge wird geprüft", async () => {
    const hidden = await createUser("versteckt", { profileVisibility: "NOBODY" });

    expect((await get("/users/search?q=verst", alice.session)).json().users).toEqual([]);
    const exact = (await get("/users/search?q=Versteckt", alice.session)).json().users;
    expect(exact).toEqual([
      {
        id: hidden.id,
        username: "versteckt",
        displayName: "versteckt",
        avatarUrl: null,
        relation: "none",
      },
    ]);

    const tooShort = await get("/users/search?q=v", alice.session);
    expect(tooShort.statusCode).toBe(400);
    expect(tooShort.json().error.code).toBe("VALIDATION_ERROR");
    expect((await get("/users/search", alice.session)).statusCode).toBe(400);
    expect((await get(`/users/search?q=${"a".repeat(33)}`, alice.session)).statusCode).toBe(400);
  });

  it("Suche liefert höchstens 20 Treffer", async () => {
    for (let i = 0; i < 25; i++) {
      await createUser(`massen_${String(i).padStart(2, "0")}`);
    }
    const users = (await get("/users/search?q=massen_", alice.session)).json().users;
    expect(users).toHaveLength(20);
  });

  it("Rate-Limit für Anfragen: 20 pro Stunde und User, danach 429", async () => {
    for (let i = 0; i < 20; i++) {
      expect((await requestFriend(alice, `niemand${i}`)).statusCode).toBe(404);
    }
    const limited = await requestFriend(alice, "bob");
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error.code).toBe("RATE_LIMITED");

    // Das Limit gilt pro User, nicht pro IP.
    expect((await requestFriend(bob, "alice")).statusCode).toBe(201);
  });

  it("Rate-Limit für die Suche: 30 pro Minute, danach 429", async () => {
    for (let i = 0; i < 30; i++) {
      expect((await get("/users/search?q=bo", alice.session)).statusCode).toBe(200);
    }
    const limited = await get("/users/search?q=bo", alice.session);
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error.code).toBe("RATE_LIMITED");
    expect((await get("/users/search?q=bo", bob.session)).statusCode).toBe(200);
  });

  it(`höchstens ${MAX_PENDING_OUTGOING} offene ausgehende Anfragen, danach 429`, async () => {
    for (let i = 0; i < MAX_PENDING_OUTGOING; i++) {
      const other = await createUser(`offen_${i}`);
      await prisma.friendship.create({
        data: {
          requesterId: alice.id,
          addresseeId: other.id,
          ...friendshipPair(alice.id, other.id),
        },
      });
    }
    const response = await requestFriend(alice, "bob");
    expect(response.statusCode).toBe(429);
    expect(response.json().error.code).toBe("TOO_MANY_PENDING_REQUESTS");
  });

  it("ohne Session 401, falscher Origin 403", async () => {
    const unauthenticated = [
      await get("/friends"),
      await get("/friends/requests"),
      await get("/users/search?q=bo"),
      await send("POST", "/friends/requests", undefined, { username: "bob" }),
      await send("POST", "/friends/requests/x/accept"),
      await send("POST", "/friends/requests/x/decline"),
      await send("DELETE", "/friends/requests/x"),
      await send("DELETE", `/friends/${bob.id}`),
    ];
    for (const response of unauthenticated) {
      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe("UNAUTHENTICATED");
    }

    const wrongOrigin = await send(
      "POST",
      "/friends/requests",
      alice.session,
      { username: "bob" },
      "https://evil.example",
    );
    expect(wrongOrigin.statusCode).toBe(403);
    expect(wrongOrigin.json().error.code).toBe("INVALID_ORIGIN");
    expect((await get("/friends/requests", bob.session)).json().incoming).toEqual([]);
  });
});
