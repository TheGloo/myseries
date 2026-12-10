import { FriendshipStatus, TitleType, type Visibility, getPrisma } from "@myseries/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { friendshipPair } from "../friends/visibility.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { USERS_READ_LIMIT_PER_MINUTE } from "./routes.js";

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

function get(url: string, token?: string): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "GET",
    url,
    cookies: token === undefined ? {} : { [SESSION_COOKIE_NAME]: token },
  });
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

async function setPrivacy(
  user: TestUser,
  privacy: {
    profileVisibility?: Visibility;
    watchlistVisibility?: Visibility;
    statsVisibility?: Visibility;
  },
) {
  await prisma.user.update({ where: { id: user.id }, data: privacy });
}

async function befriend(
  requester: TestUser,
  addressee: TestUser,
  status: FriendshipStatus = FriendshipStatus.ACCEPTED,
) {
  await prisma.friendship.create({
    data: {
      requesterId: requester.id,
      addresseeId: addressee.id,
      ...friendshipPair(requester.id, addressee.id),
      status,
      respondedAt: status === FriendshipStatus.PENDING ? null : new Date(),
    },
  });
}

describe("Users-API ohne DB", () => {
  beforeEach(async () => {
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it("lehnt einen ungültigen Status mit 400 ab", async () => {
    const response = await get("/users/alice/watchlists/abc?status=FOO");
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe("VALIDATION_ERROR");
  });
});

describe.skipIf(!dbReady)("Users-API (mit Test-DB)", () => {
  let owner: TestUser;
  let friend: TestUser;
  let stranger: TestUser;
  let defaultListId: string;
  let secondListId: string;

  beforeEach(async () => {
    await resetDatabase();
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
    owner = await register("owner");
    friend = await register("friend");
    stranger = await register("stranger");
    await befriend(owner, friend);

    const defaultList = await prisma.watchlist.findFirstOrThrow({
      where: { userId: owner.id, isDefault: true },
    });
    defaultListId = defaultList.id;
    const second = await prisma.watchlist.create({ data: { userId: owner.id, name: "Später" } });
    secondListId = second.id;
    const [movie, show] = await Promise.all([
      prisma.title.create({
        data: {
          tmdbId: 603,
          type: TitleType.MOVIE,
          name: "Matrix",
          posterPath: "/matrix.jpg",
          fetchedAt: new Date(),
        },
      }),
      prisma.title.create({
        data: { tmdbId: 1399, type: TitleType.TV, name: "Serie", fetchedAt: new Date() },
      }),
    ]);
    await prisma.watchlistItem.createMany({
      data: [
        { watchlistId: defaultListId, titleId: movie.id, status: "WATCHED" },
        { watchlistId: defaultListId, titleId: show.id, status: "PLANNED" },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function expectNotFound(response: LightMyRequestResponse, reference?: unknown) {
    expect(response.statusCode).toBe(404);
    const body = response.json();
    expect(body.error.code).toBe("NOT_FOUND");
    if (reference !== undefined) {
      expect(body).toEqual(reference);
    }
    return body;
  }

  describe("GET /users/:username/profile", () => {
    it("Eigentümer: 200 mit isSelf und allen Freigaben, ohne E-Mail und Privacy-Rohwerte", async () => {
      await setPrivacy(owner, {
        profileVisibility: "NOBODY",
        watchlistVisibility: "NOBODY",
        statsVisibility: "NOBODY",
      });
      const response = await get("/users/owner/profile", owner.session);
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body).toEqual({
        id: owner.id,
        username: "owner",
        displayName: "owner",
        avatarUrl: null,
        memberSince: expect.any(String),
        relation: "none",
        isSelf: true,
        can: { stats: true, watchlists: true },
        nowWatching: null,
        favoriteSeries: null,
      });
      expect(new Date(body.memberSince).toISOString()).toBe(body.memberSince);
      const raw = response.body;
      expect(raw).not.toContain("@example.com");
      expect(raw).not.toContain("passwordHash");
      expect(raw).not.toContain("Visibility");
      expect(raw).not.toContain("NOBODY");
    });

    it("Freund: 200 bei FRIENDS; Fremder: 404 bei FRIENDS", async () => {
      const asFriend = await get("/users/owner/profile", friend.session);
      expect(asFriend.statusCode).toBe(200);
      expect(asFriend.json()).toMatchObject({
        relation: "friends",
        isSelf: false,
        can: { stats: true, watchlists: true },
      });

      await expectNotFound(await get("/users/owner/profile", stranger.session));
    });

    it("anonym nur bei PUBLIC 200", async () => {
      await expectNotFound(await get("/users/owner/profile"));
      await setPrivacy(owner, { profileVisibility: "PUBLIC" });
      const response = await get("/users/owner/profile");
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        relation: "none",
        isSelf: false,
        can: { stats: false, watchlists: false },
      });
    });

    it("NOBODY: 404 für alle ausser den Eigentümer", async () => {
      await setPrivacy(owner, { profileVisibility: "NOBODY" });
      await expectNotFound(await get("/users/owner/profile", friend.session));
      await expectNotFound(await get("/users/owner/profile", stranger.session));
      await expectNotFound(await get("/users/owner/profile"));
      expect((await get("/users/owner/profile", owner.session)).statusCode).toBe(200);
    });

    it("löst den Benutzernamen case-insensitive auf", async () => {
      const response = await get("/users/OWNER/profile", friend.session);
      expect(response.statusCode).toBe(200);
      expect(response.json().username).toBe("owner");
    });

    it("unbekannter Username: 404 mit demselben Body wie fehlende Berechtigung", async () => {
      const forbidden = await expectNotFound(await get("/users/owner/profile", stranger.session));
      await expectNotFound(await get("/users/gibtesnicht/profile", stranger.session), forbidden);
      await expectNotFound(await get("/users/gibtesnicht/profile"), forbidden);
    });

    it("relation: none, friends, outgoing, incoming", async () => {
      await setPrivacy(stranger, { profileVisibility: "PUBLIC" });
      await setPrivacy(owner, { profileVisibility: "PUBLIC" });
      const incomingUser = await register("incoming");
      await setPrivacy(incomingUser, { profileVisibility: "PUBLIC" });

      const relation = async (viewer: TestUser, username: string) => {
        const response = await get(`/users/${username}/profile`, viewer.session);
        expect(response.statusCode).toBe(200);
        return response.json().relation;
      };

      expect(await relation(owner, "stranger")).toBe("none");
      expect(await relation(owner, "friend")).toBe("friends");
      expect(await relation(friend, "owner")).toBe("friends");

      await befriend(owner, stranger, FriendshipStatus.PENDING);
      expect(await relation(owner, "stranger")).toBe("outgoing");
      expect(await relation(stranger, "owner")).toBe("incoming");

      await befriend(incomingUser, owner, FriendshipStatus.DECLINED);
      expect(await relation(owner, "incoming")).toBe("none");
    });
  });

  describe("GET /users/:username/watchlists", () => {
    it("Freund: Listen mit Standardliste zuerst und Anzahl Einträge", async () => {
      const response = await get("/users/owner/watchlists", friend.session);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([
        {
          id: defaultListId,
          name: "Meine Watchlist",
          isDefault: true,
          itemCount: 2,
          previewPosters: ["/matrix.jpg"],
        },
        { id: secondListId, name: "Später", isDefault: false, itemCount: 0, previewPosters: [] },
      ]);
    });

    it("previewPosters nur für sichtbare Listen: anonym bei PUBLIC ja, sonst 404 ohne Poster", async () => {
      const hidden = await get("/users/owner/watchlists");
      await expectNotFound(hidden);
      expect(hidden.body).not.toContain("/matrix.jpg");

      await setPrivacy(owner, { profileVisibility: "PUBLIC", watchlistVisibility: "PUBLIC" });
      const response = await get("/users/owner/watchlists");
      expect(response.statusCode).toBe(200);
      expect(response.json()[0].previewPosters).toEqual(["/matrix.jpg"]);
    });

    it("Eigentümer sieht seine Listen auch bei NOBODY", async () => {
      await setPrivacy(owner, { profileVisibility: "NOBODY", watchlistVisibility: "NOBODY" });
      const response = await get("/users/owner/watchlists", owner.session);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toHaveLength(2);
    });

    it("Fremder 404 bei FRIENDS; anonym nur bei PUBLIC", async () => {
      await expectNotFound(await get("/users/owner/watchlists", stranger.session));
      await setPrivacy(owner, { profileVisibility: "PUBLIC", watchlistVisibility: "PUBLIC" });
      expect((await get("/users/owner/watchlists")).statusCode).toBe(200);
      expect((await get("/users/owner/watchlists", stranger.session)).statusCode).toBe(200);
    });

    it("Watchlists offen, aber Profil zu → 404", async () => {
      await setPrivacy(owner, { profileVisibility: "NOBODY", watchlistVisibility: "PUBLIC" });
      await expectNotFound(await get("/users/owner/watchlists", friend.session));
      await expectNotFound(await get("/users/owner/watchlists"));
    });

    it("Profil offen, Watchlists NOBODY → 404, Profil meldet can.watchlists = false", async () => {
      await setPrivacy(owner, { watchlistVisibility: "NOBODY" });
      await expectNotFound(await get("/users/owner/watchlists", friend.session));
      const profile = await get("/users/owner/profile", friend.session);
      expect(profile.json().can).toEqual({ stats: true, watchlists: false });
    });
  });

  describe("GET /users/:username/watchlists/:id", () => {
    it("Freund: gleiche Form wie GET /watchlists/:id, mit Statusfilter", async () => {
      const own = await get(`/watchlists/${defaultListId}`, owner.session);
      const response = await get(`/users/owner/watchlists/${defaultListId}`, friend.session);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(own.json());

      const filtered = await get(
        `/users/owner/watchlists/${defaultListId}?status=WATCHED`,
        friend.session,
      );
      expect(filtered.statusCode).toBe(200);
      const body = filtered.json();
      expect(body.watchlist.itemCount).toBe(2);
      expect(body.items).toHaveLength(1);
      expect(body.items[0].titleId).toBe("movie-603");
    });

    it("Listen-ID eines anderen Users unter falschem Username → 404", async () => {
      const friendList = await prisma.watchlist.findFirstOrThrow({
        where: { userId: friend.id, isDefault: true },
      });
      const forbidden = await expectNotFound(
        await get(`/users/owner/watchlists/${defaultListId}`, stranger.session),
      );
      // friend darf owners Listen sehen, aber seine eigene Liste gehört nicht owner.
      await expectNotFound(
        await get(`/users/owner/watchlists/${friendList.id}`, friend.session),
        forbidden,
      );
      await expectNotFound(
        await get(`/users/owner/watchlists/${friendList.id}`, owner.session),
        forbidden,
      );
    });

    it("ohne Berechtigung 404, Eigentümer 200 auch bei NOBODY", async () => {
      await setPrivacy(owner, { profileVisibility: "NOBODY" });
      await expectNotFound(await get(`/users/owner/watchlists/${defaultListId}`, friend.session));
      await expectNotFound(await get(`/users/owner/watchlists/${defaultListId}`));
      const own = await get(`/users/owner/watchlists/${defaultListId}`, owner.session);
      expect(own.statusCode).toBe(200);
    });

    it("ungültiger Status → 400", async () => {
      const response = await get(
        `/users/owner/watchlists/${defaultListId}?status=DONE`,
        friend.session,
      );
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("VALIDATION_ERROR");
    });
  });

  describe("Rate-Limit", () => {
    it(`liefert nach ${USERS_READ_LIMIT_PER_MINUTE} Requests pro Minute 429 (pro User)`, async () => {
      for (let i = 0; i < USERS_READ_LIMIT_PER_MINUTE; i += 1) {
        const response = await get("/users/owner/profile", friend.session);
        expect(response.statusCode).toBe(200);
      }
      const blocked = await get("/users/owner/watchlists", friend.session);
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().error.code).toBe("RATE_LIMITED");
      expect(blocked.headers["retry-after"]).toBeDefined();

      // Anderer User hat ein eigenes Kontingent.
      expect((await get("/users/owner/profile", owner.session)).statusCode).toBe(200);
    });

    it("zählt anonyme Requests pro IP", async () => {
      await setPrivacy(owner, { profileVisibility: "PUBLIC" });
      for (let i = 0; i < USERS_READ_LIMIT_PER_MINUTE; i += 1) {
        expect((await get("/users/owner/profile")).statusCode).toBe(200);
      }
      expect((await get("/users/owner/profile")).statusCode).toBe(429);
    });
  });
});
