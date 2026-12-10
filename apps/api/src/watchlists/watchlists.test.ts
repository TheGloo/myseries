import { TitleType, getPrisma } from "@myseries/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { createTmdbMock, movie } from "../catalog/fixtures.test-utils.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { TmdbNotFoundError } from "../tmdb/index.js";
import { DEFAULT_WATCHLIST_NAME, MAX_WATCHLISTS_PER_USER } from "./service.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

const alice = { email: "alice@example.com", username: "alice", password: "sehr-geheimes-passwort" };
const bob = { email: "bob@example.com", username: "bob", password: "noch-geheimeres-passwort" };

let app: FastifyInstance;
let tmdb: ReturnType<typeof createTmdbMock>;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

function call(
  method: Method,
  url: string,
  options: { token?: string; payload?: unknown; origin?: string } = {},
) {
  const headers: Record<string, string> = {};
  if (method !== "GET") {
    headers.origin = options.origin ?? WEB_URL;
    headers["content-type"] = "application/json";
  }
  return app.inject({
    method,
    url,
    headers,
    payload: options.payload === undefined ? undefined : JSON.stringify(options.payload),
    cookies: options.token === undefined ? {} : { [SESSION_COOKIE_NAME]: options.token },
  });
}

function sessionToken(response: LightMyRequestResponse): string {
  const value = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)?.value;
  expect(value).toBeDefined();
  return value ?? "";
}

async function register(user: typeof alice): Promise<string> {
  const response = await call("POST", "/auth/register", { payload: user });
  expect(response.statusCode).toBe(201);
  return sessionToken(response);
}

async function createTitle(tmdbId: number, name = `Film ${tmdbId}`) {
  return prisma.title.create({
    data: { tmdbId, type: TitleType.MOVIE, name, genres: [], fetchedAt: new Date() },
  });
}

async function lists(token: string) {
  const response = await call("GET", "/watchlists", { token });
  expect(response.statusCode).toBe(200);
  return response.json().watchlists as { id: string; name: string; isDefault: boolean }[];
}

async function defaultListId(token: string): Promise<string> {
  const found = (await lists(token)).find((list) => list.isDefault);
  expect(found).toBeDefined();
  return found?.id ?? "";
}

async function createList(token: string, name: string): Promise<string> {
  const response = await call("POST", "/watchlists", { token, payload: { name } });
  expect(response.statusCode).toBe(201);
  return response.json().watchlist.id;
}

async function addItem(token: string, listId: string, titleId: string, status?: string) {
  return call("POST", `/watchlists/${listId}/items`, { token, payload: { titleId, status } });
}

describe.skipIf(!dbReady)("Watchlist-API (mit Test-DB)", () => {
  beforeEach(async () => {
    await resetDatabase();
    tmdb = createTmdbMock();
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true }, prisma, tmdb });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("Standardliste", () => {
    it("neuer User hat nach der Registrierung genau eine Standardliste", async () => {
      const token = await register(alice);
      const user = await prisma.user.findUniqueOrThrow({ where: { username: "alice" } });
      const rows = await prisma.watchlist.findMany({ where: { userId: user.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ name: DEFAULT_WATCHLIST_NAME, isDefault: true });

      const response = await lists(token);
      expect(response).toEqual([
        expect.objectContaining({ name: DEFAULT_WATCHLIST_NAME, isDefault: true, itemCount: 0 }),
      ]);
    });

    it("parallele GET /watchlists erzeugen für Bestandsuser genau eine Standardliste", async () => {
      const token = await register(alice);
      await prisma.watchlist.deleteMany({});

      const responses = await Promise.all(
        Array.from({ length: 8 }, () => call("GET", "/watchlists", { token })),
      );
      for (const response of responses) {
        expect(response.statusCode).toBe(200);
        expect(response.json().watchlists).toHaveLength(1);
      }
      expect(await prisma.watchlist.count({ where: { isDefault: true } })).toBe(1);
    });

    it("Standardliste löschen liefert 409, umbenennen ist erlaubt", async () => {
      const token = await register(alice);
      const id = await defaultListId(token);

      const del = await call("DELETE", `/watchlists/${id}`, { token });
      expect(del.statusCode).toBe(409);
      expect(del.json().error.code).toBe("DEFAULT_WATCHLIST");

      const rename = await call("PATCH", `/watchlists/${id}`, {
        token,
        payload: { name: "Alles" },
      });
      expect(rename.statusCode).toBe(200);
      expect(rename.json().watchlist).toMatchObject({ name: "Alles", isDefault: true });
    });
  });

  describe("Listen-CRUD", () => {
    it("legt an, liest, benennt um und löscht", async () => {
      const token = await register(alice);

      const created = await call("POST", "/watchlists", { token, payload: { name: "  Krimis  " } });
      expect(created.statusCode).toBe(201);
      const list = created.json().watchlist;
      expect(list).toMatchObject({ name: "Krimis", isDefault: false, itemCount: 0 });

      expect((await lists(token)).map((l) => l.name)).toEqual([DEFAULT_WATCHLIST_NAME, "Krimis"]);

      const read = await call("GET", `/watchlists/${list.id}`, { token });
      expect(read.statusCode).toBe(200);
      expect(read.json()).toMatchObject({ watchlist: { id: list.id, name: "Krimis" }, items: [] });

      const renamed = await call("PATCH", `/watchlists/${list.id}`, {
        token,
        payload: { name: "Thriller" },
      });
      expect(renamed.statusCode).toBe(200);
      expect(renamed.json().watchlist.name).toBe("Thriller");

      const deleted = await call("DELETE", `/watchlists/${list.id}`, { token });
      expect(deleted.statusCode).toBe(204);
      expect((await call("GET", `/watchlists/${list.id}`, { token })).statusCode).toBe(404);
    });

    it("doppelter Name liefert 409 (anlegen und umbenennen)", async () => {
      const token = await register(alice);
      await createList(token, "Krimis");
      const other = await createList(token, "Doku");

      const dup = await call("POST", "/watchlists", { token, payload: { name: "Krimis" } });
      expect(dup.statusCode).toBe(409);
      expect(dup.json().error.code).toBe("WATCHLIST_NAME_TAKEN");

      const rename = await call("PATCH", `/watchlists/${other}`, {
        token,
        payload: { name: "Krimis" },
      });
      expect(rename.statusCode).toBe(409);
    });

    it("gleicher Name bei verschiedenen Usern ist erlaubt", async () => {
      const aliceToken = await register(alice);
      const bobToken = await register(bob);
      await createList(aliceToken, "Krimis");
      await createList(bobToken, "Krimis");
    });

    it("validiert den Namen (1–60 Zeichen)", async () => {
      const token = await register(alice);
      for (const name of ["", "   ", "x".repeat(61), 42]) {
        const response = await call("POST", "/watchlists", { token, payload: { name } });
        expect(response.statusCode).toBe(400);
        expect(response.json().error.code).toBe("VALIDATION_ERROR");
      }
      const ok = await call("POST", "/watchlists", { token, payload: { name: "x".repeat(60) } });
      expect(ok.statusCode).toBe(201);
    });

    it(`begrenzt auf ${MAX_WATCHLISTS_PER_USER} Listen pro User`, async () => {
      const token = await register(alice);
      const user = await prisma.user.findUniqueOrThrow({ where: { username: "alice" } });
      await prisma.watchlist.createMany({
        data: Array.from({ length: MAX_WATCHLISTS_PER_USER - 1 }, (_, i) => ({
          userId: user.id,
          name: `Liste ${i}`,
        })),
      });
      const response = await call("POST", "/watchlists", { token, payload: { name: "Zu viel" } });
      expect(response.statusCode).toBe(409);
      expect(response.json().error.code).toBe("WATCHLIST_LIMIT_REACHED");
    });
  });

  describe("previewPosters", () => {
    async function seedItems(
      listId: string,
      entries: { tmdbId: number; posterPath: string | null; addedAt: Date }[],
    ) {
      for (const entry of entries) {
        const title = await prisma.title.create({
          data: {
            tmdbId: entry.tmdbId,
            type: TitleType.MOVIE,
            name: `Film ${entry.tmdbId}`,
            posterPath: entry.posterPath,
            genres: [],
            fetchedAt: new Date(),
          },
        });
        await prisma.watchlistItem.create({
          data: { watchlistId: listId, titleId: title.id, addedAt: entry.addedAt },
        });
      }
    }

    const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute));

    it("liefert bis zu 4 Poster, neueste zuerst, ohne Einträge ohne Poster", async () => {
      const token = await register(alice);
      const listId = await defaultListId(token);
      await seedItems(listId, [
        { tmdbId: 1, posterPath: "/p1.jpg", addedAt: at(1) },
        { tmdbId: 2, posterPath: "/p2.jpg", addedAt: at(2) },
        { tmdbId: 3, posterPath: "/p3.jpg", addedAt: at(3) },
        { tmdbId: 4, posterPath: null, addedAt: at(6) },
        { tmdbId: 5, posterPath: "", addedAt: at(7) },
        { tmdbId: 6, posterPath: "/p6.jpg", addedAt: at(4) },
        { tmdbId: 7, posterPath: "/p7.jpg", addedAt: at(5) },
      ]);

      const [list] = (await call("GET", "/watchlists", { token })).json().watchlists;
      expect(list.itemCount).toBe(7);
      expect(list.previewPosters).toEqual(["/p7.jpg", "/p6.jpg", "/p3.jpg", "/p2.jpg"]);
    });

    it("gleiches addedAt: Reihenfolge nach id", async () => {
      const token = await register(alice);
      const listId = await defaultListId(token);
      await seedItems(listId, [
        { tmdbId: 11, posterPath: "/a.jpg", addedAt: at(1) },
        { tmdbId: 12, posterPath: "/b.jpg", addedAt: at(1) },
      ]);
      const rows = await prisma.watchlistItem.findMany({
        where: { watchlistId: listId },
        select: { id: true, title: { select: { posterPath: true } } },
        orderBy: { id: "asc" },
      });

      const [list] = (await call("GET", "/watchlists", { token })).json().watchlists;
      expect(list.previewPosters).toEqual(rows.map((row) => row.title.posterPath));
    });

    it("POST liefert [], PATCH und GET /watchlists/:id liefern die Poster", async () => {
      const token = await register(alice);
      const created = await call("POST", "/watchlists", { token, payload: { name: "Krimis" } });
      expect(created.statusCode).toBe(201);
      const listId = created.json().watchlist.id;
      expect(created.json().watchlist.previewPosters).toEqual([]);

      await seedItems(listId, [
        { tmdbId: 21, posterPath: "/k1.jpg", addedAt: at(1) },
        { tmdbId: 22, posterPath: "/k2.jpg", addedAt: at(2) },
      ]);

      const renamed = await call("PATCH", `/watchlists/${listId}`, {
        token,
        payload: { name: "Thriller" },
      });
      expect(renamed.statusCode).toBe(200);
      expect(renamed.json().watchlist).toMatchObject({
        name: "Thriller",
        itemCount: 2,
        previewPosters: ["/k2.jpg", "/k1.jpg"],
      });

      const read = await call("GET", `/watchlists/${listId}`, { token });
      expect(read.json().watchlist.previewPosters).toEqual(["/k2.jpg", "/k1.jpg"]);
    });

    it("leere Liste liefert []", async () => {
      const token = await register(alice);
      const [list] = (await call("GET", "/watchlists", { token })).json().watchlists;
      expect(list).toMatchObject({ itemCount: 0, previewPosters: [] });
    });
  });

  describe("Einträge", () => {
    it("fügt hinzu, doppelt 409, unbekannter Titel 404", async () => {
      const token = await register(alice);
      const listId = await defaultListId(token);
      await createTitle(603, "The Matrix");

      const added = await addItem(token, listId, "movie-603");
      expect(added.statusCode).toBe(201);
      expect(added.json().item).toMatchObject({
        watchlistId: listId,
        titleId: "movie-603",
        status: "PLANNED",
        title: { id: "movie-603", type: "movie", tmdbId: 603, name: "The Matrix" },
      });

      const dup = await addItem(token, listId, "movie-603");
      expect(dup.statusCode).toBe(409);
      expect(dup.json().error.code).toBe("ALREADY_IN_WATCHLIST");

      tmdb.getMovie.mockRejectedValue(new TmdbNotFoundError("nicht gefunden"));
      const unknown = await addItem(token, listId, "movie-999999");
      expect(unknown.statusCode).toBe(404);
      expect(unknown.json().error.code).toBe("NOT_FOUND");

      const invalid = await addItem(token, listId, "buch-1");
      expect(invalid.statusCode).toBe(400);
    });

    it("lädt einen noch nicht zwischengespeicherten Titel über den Katalog", async () => {
      const token = await register(alice);
      const listId = await defaultListId(token);
      tmdb.getMovie.mockResolvedValue(movie(550));

      const added = await addItem(token, listId, "movie-550", "WATCHING");
      expect(added.statusCode).toBe(201);
      expect(added.json().item).toMatchObject({ titleId: "movie-550", status: "WATCHING" });
      expect(tmdb.getMovie).toHaveBeenCalledWith(550);
    });

    it("ändert den Status, filtert nach Status und entfernt", async () => {
      const token = await register(alice);
      const listId = await defaultListId(token);
      await createTitle(1);
      await createTitle(2);
      const first = (await addItem(token, listId, "movie-1")).json().item;
      await addItem(token, listId, "movie-2", "WATCHED");

      const patched = await call("PATCH", `/watchlists/${listId}/items/${first.id}`, {
        token,
        payload: { status: "WATCHING" },
      });
      expect(patched.statusCode).toBe(200);
      expect(patched.json().item.status).toBe("WATCHING");

      const watching = await call("GET", `/watchlists/${listId}?status=WATCHING`, { token });
      expect(watching.statusCode).toBe(200);
      expect(watching.json().items.map((i: { titleId: string }) => i.titleId)).toEqual(["movie-1"]);
      expect(watching.json().watchlist.itemCount).toBe(2);

      const all = await call("GET", `/watchlists/${listId}`, { token });
      expect(all.json().items).toHaveLength(2);

      const invalidFilter = await call("GET", `/watchlists/${listId}?status=DONE`, { token });
      expect(invalidFilter.statusCode).toBe(400);
      expect(invalidFilter.json().error.code).toBe("VALIDATION_ERROR");

      const invalidStatus = await call("PATCH", `/watchlists/${listId}/items/${first.id}`, {
        token,
        payload: { status: "done" },
      });
      expect(invalidStatus.statusCode).toBe(400);

      const empty = await call("PATCH", `/watchlists/${listId}/items/${first.id}`, {
        token,
        payload: {},
      });
      expect(empty.statusCode).toBe(400);

      const removed = await call("DELETE", `/watchlists/${listId}/items/${first.id}`, { token });
      expect(removed.statusCode).toBe(204);
      const again = await call("DELETE", `/watchlists/${listId}/items/${first.id}`, { token });
      expect(again.statusCode).toBe(404);
      expect((await call("GET", `/watchlists/${listId}`, { token })).json().items).toHaveLength(1);
    });

    it("verschiebt in eine eigene Liste, Duplikat im Ziel 409", async () => {
      const token = await register(alice);
      const source = await defaultListId(token);
      const target = await createList(token, "Später");
      await createTitle(1);
      await createTitle(2);
      const item = (await addItem(token, source, "movie-1")).json().item;
      await addItem(token, target, "movie-2");

      const moved = await call("PATCH", `/watchlists/${source}/items/${item.id}`, {
        token,
        payload: { watchlistId: target, status: "WATCHED" },
      });
      expect(moved.statusCode).toBe(200);
      expect(moved.json().item).toMatchObject({
        id: item.id,
        watchlistId: target,
        status: "WATCHED",
      });
      expect((await call("GET", `/watchlists/${source}`, { token })).json().items).toHaveLength(0);
      expect((await call("GET", `/watchlists/${target}`, { token })).json().items).toHaveLength(2);

      // Alte Liste in der URL passt nicht mehr zum Eintrag.
      const stale = await call("PATCH", `/watchlists/${source}/items/${item.id}`, {
        token,
        payload: { status: "PLANNED" },
      });
      expect(stale.statusCode).toBe(404);

      const back = (await addItem(token, source, "movie-1")).json().item;
      const dup = await call("PATCH", `/watchlists/${source}/items/${back.id}`, {
        token,
        payload: { watchlistId: target },
      });
      expect(dup.statusCode).toBe(409);
      expect(dup.json().error.code).toBe("ALREADY_IN_WATCHLIST");
    });

    it("GET /titles/:id/watchlist-membership listet die eigenen Listen mit dem Titel", async () => {
      const aliceToken = await register(alice);
      const bobToken = await register(bob);
      const aliceDefault = await defaultListId(aliceToken);
      const aliceOther = await createList(aliceToken, "Favoriten");
      await createTitle(603);
      await addItem(aliceToken, aliceDefault, "movie-603");
      await addItem(aliceToken, aliceOther, "movie-603", "WATCHED");
      await addItem(bobToken, await defaultListId(bobToken), "movie-603");

      const response = await call("GET", "/titles/movie-603/watchlist-membership", {
        token: aliceToken,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        titleId: "movie-603",
        memberships: [
          { watchlistId: aliceDefault, isDefault: true, status: "PLANNED" },
          { watchlistId: aliceOther, watchlistName: "Favoriten", status: "WATCHED" },
        ],
      });
      expect(response.json().memberships).toHaveLength(2);

      const none = await call("GET", "/titles/tv-1/watchlist-membership", { token: aliceToken });
      expect(none.statusCode).toBe(200);
      expect(none.json().memberships).toEqual([]);

      const invalid = await call("GET", "/titles/x-1/watchlist-membership", { token: aliceToken });
      expect(invalid.statusCode).toBe(400);
    });
  });

  describe("Reihenfolge von «Geplant»", () => {
    async function plannedIds(token: string, listId: string): Promise<string[]> {
      const response = await call("GET", `/watchlists/${listId}?status=PLANNED`, { token });
      expect(response.statusCode).toBe(200);
      return response.json().items.map((item: { titleId: string }) => item.titleId);
    }

    function reorder(token: string, listId: string, itemIds: string[]) {
      return call("PUT", `/watchlists/${listId}/planned-order`, { token, payload: { itemIds } });
    }

    it("speichert die Reihenfolge, neue Einträge folgen danach", async () => {
      const token = await register(alice);
      const listId = await defaultListId(token);
      for (const id of [1, 2, 3, 4]) {
        await createTitle(id);
      }
      const one = (await addItem(token, listId, "movie-1")).json().item;
      const two = (await addItem(token, listId, "movie-2")).json().item;
      const three = (await addItem(token, listId, "movie-3")).json().item;
      await addItem(token, listId, "movie-4", "WATCHED");
      // Ohne Sortierung: neueste zuerst.
      expect(await plannedIds(token, listId)).toEqual(["movie-3", "movie-2", "movie-1"]);

      const saved = await reorder(token, listId, [two.id, one.id, three.id]);
      expect(saved.statusCode).toBe(200);
      expect(saved.json().items.map((item: { position: number }) => item.position)).toEqual([
        0, 1, 2,
      ]);
      expect(await plannedIds(token, listId)).toEqual(["movie-2", "movie-1", "movie-3"]);

      await createTitle(5);
      await addItem(token, listId, "movie-5");
      expect(await plannedIds(token, listId)).toEqual(["movie-2", "movie-1", "movie-3", "movie-5"]);
    });

    it("Statuswechsel setzt den Platz zurück", async () => {
      const token = await register(alice);
      const listId = await defaultListId(token);
      await createTitle(1);
      await createTitle(2);
      const one = (await addItem(token, listId, "movie-1")).json().item;
      const two = (await addItem(token, listId, "movie-2")).json().item;
      expect((await reorder(token, listId, [one.id, two.id])).statusCode).toBe(200);

      const watching = await call("PATCH", `/watchlists/${listId}/items/${one.id}`, {
        token,
        payload: { status: "WATCHING" },
      });
      expect(watching.json().item.position).toBeNull();
      await call("PATCH", `/watchlists/${listId}/items/${one.id}`, {
        token,
        payload: { status: "PLANNED" },
      });
      expect(await plannedIds(token, listId)).toEqual(["movie-2", "movie-1"]);
    });

    it("unvollständige, fremde oder doppelte Einträge werden abgelehnt", async () => {
      const aliceToken = await register(alice);
      const bobToken = await register(bob);
      const listId = await defaultListId(aliceToken);
      await createTitle(1);
      await createTitle(2);
      const one = (await addItem(aliceToken, listId, "movie-1")).json().item;
      const two = (await addItem(aliceToken, listId, "movie-2")).json().item;

      const missing = await reorder(aliceToken, listId, [one.id]);
      expect(missing.statusCode).toBe(409);
      expect(missing.json().error.code).toBe("PLANNED_ORDER_OUTDATED");

      const unknown = await reorder(aliceToken, listId, [one.id, "fremd"]);
      expect(unknown.statusCode).toBe(409);

      const duplicate = await reorder(aliceToken, listId, [one.id, one.id]);
      expect(duplicate.statusCode).toBe(400);

      const foreign = await reorder(bobToken, listId, [two.id, one.id]);
      expect(foreign.statusCode).toBe(404);
      expect(await plannedIds(aliceToken, listId)).toEqual(["movie-2", "movie-1"]);
    });
  });

  describe("Zugriffsschutz", () => {
    it("ohne Session liefern alle Routen 401", async () => {
      const requests: [Method, string, unknown?][] = [
        ["GET", "/watchlists"],
        ["POST", "/watchlists", { name: "X" }],
        ["GET", "/watchlists/abc"],
        ["PATCH", "/watchlists/abc", { name: "X" }],
        ["DELETE", "/watchlists/abc"],
        ["POST", "/watchlists/abc/items", { titleId: "movie-1" }],
        ["PATCH", "/watchlists/abc/items/def", { status: "WATCHED" }],
        ["DELETE", "/watchlists/abc/items/def"],
        ["GET", "/titles/movie-1/watchlist-membership"],
      ];
      for (const [method, url, payload] of requests) {
        const response = await call(method, url, { payload });
        expect(response.statusCode, `${method} ${url}`).toBe(401);
        expect(response.json().error.code).toBe("UNAUTHENTICATED");
      }
    });

    it("falscher Origin liefert 403", async () => {
      const token = await register(alice);
      const response = await call("POST", "/watchlists", {
        token,
        payload: { name: "X" },
        origin: "https://evil.example.com",
      });
      expect(response.statusCode).toBe(403);
      expect(response.json().error.code).toBe("INVALID_ORIGIN");
    });

    it("fremde Listen und Einträge liefern 404 und bleiben unverändert", async () => {
      const aliceToken = await register(alice);
      const bobToken = await register(bob);
      const aliceList = await createList(aliceToken, "Privat");
      await createTitle(1);
      const aliceItem = (await addItem(aliceToken, aliceList, "movie-1")).json().item;
      const bobList = await defaultListId(bobToken);

      const attempts: [Method, string, unknown?][] = [
        ["GET", `/watchlists/${aliceList}`],
        ["PATCH", `/watchlists/${aliceList}`, { name: "Gehackt" }],
        ["DELETE", `/watchlists/${aliceList}`],
        ["POST", `/watchlists/${aliceList}/items`, { titleId: "movie-1" }],
        ["PATCH", `/watchlists/${aliceList}/items/${aliceItem.id}`, { status: "WATCHED" }],
        ["DELETE", `/watchlists/${aliceList}/items/${aliceItem.id}`],
        // Fremdes Item über die eigene Liste ansprechen.
        ["PATCH", `/watchlists/${bobList}/items/${aliceItem.id}`, { status: "WATCHED" }],
        ["DELETE", `/watchlists/${bobList}/items/${aliceItem.id}`],
        ["GET", "/watchlists/gibt-es-nicht"],
      ];
      for (const [method, url, payload] of attempts) {
        const response = await call(method, url, { token: bobToken, payload });
        expect(response.statusCode, `${method} ${url}`).toBe(404);
        expect(response.json().error.code).toBe("NOT_FOUND");
      }

      const list = await prisma.watchlist.findUniqueOrThrow({
        where: { id: aliceList },
        include: { items: true },
      });
      expect(list.name).toBe("Privat");
      expect(list.items).toEqual([
        expect.objectContaining({ id: aliceItem.id, status: "PLANNED" }),
      ]);
    });

    it("Verschieben in eine fremde Liste liefert 404", async () => {
      const aliceToken = await register(alice);
      const bobToken = await register(bob);
      const aliceList = await defaultListId(aliceToken);
      const bobList = await defaultListId(bobToken);
      await createTitle(1);
      const item = (await addItem(aliceToken, aliceList, "movie-1")).json().item;

      const response = await call("PATCH", `/watchlists/${aliceList}/items/${item.id}`, {
        token: aliceToken,
        payload: { watchlistId: bobList },
      });
      expect(response.statusCode).toBe(404);
      expect(await prisma.watchlistItem.count({ where: { watchlistId: bobList } })).toBe(0);
      expect(
        (await prisma.watchlistItem.findUniqueOrThrow({ where: { id: item.id } })).watchlistId,
      ).toBe(aliceList);
    });
  });

  describe("watchedAt", () => {
    async function storedWatchedAt(itemId: string): Promise<Date | null> {
      return (await prisma.watchlistItem.findUniqueOrThrow({ where: { id: itemId } })).watchedAt;
    }

    function patchItem(token: string, listId: string, itemId: string, payload: unknown) {
      return call("PATCH", `/watchlists/${listId}/items/${itemId}`, { token, payload });
    }

    it("beim Anlegen: gesetzt bei WATCHED, sonst null", async () => {
      const token = await register(alice);
      const listId = await defaultListId(token);
      await createTitle(1);
      await createTitle(2);

      const before = Date.now();
      const watched = await addItem(token, listId, "movie-1", "WATCHED");
      expect(watched.statusCode).toBe(201);
      const watchedItem = watched.json().item;
      expect(watchedItem.watchedAt).toEqual(expect.any(String));
      expect(new Date(watchedItem.watchedAt).getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect(await storedWatchedAt(watchedItem.id)).not.toBeNull();

      const planned = (await addItem(token, listId, "movie-2")).json().item;
      expect(planned.watchedAt).toBeNull();
      expect(await storedWatchedAt(planned.id)).toBeNull();
    });

    it("Statuswechsel: zu WATCHED setzt, weg von WATCHED löscht, gleicher Status behält", async () => {
      const token = await register(alice);
      const listId = await defaultListId(token);
      await createTitle(1);
      const item = (await addItem(token, listId, "movie-1", "WATCHING")).json().item;
      expect(item.watchedAt).toBeNull();

      const toWatched = await patchItem(token, listId, item.id, { status: "WATCHED" });
      expect(toWatched.statusCode).toBe(200);
      const first = toWatched.json().item.watchedAt;
      expect(first).toEqual(expect.any(String));

      // Erneut WATCHED: Zeitpunkt bleibt unverändert.
      const fixed = new Date("2026-01-05T10:00:00.000Z");
      await prisma.watchlistItem.update({ where: { id: item.id }, data: { watchedAt: fixed } });
      const again = await patchItem(token, listId, item.id, { status: "WATCHED" });
      expect(again.json().item.watchedAt).toBe(fixed.toISOString());

      const back = await patchItem(token, listId, item.id, { status: "PLANNED" });
      expect(back.json().item.watchedAt).toBeNull();
      expect(await storedWatchedAt(item.id)).toBeNull();

      const watchedAgain = await patchItem(token, listId, item.id, { status: "WATCHED" });
      expect(watchedAgain.json().item.watchedAt).toEqual(expect.any(String));
      expect(watchedAgain.json().item.watchedAt).not.toBe(fixed.toISOString());

      const watching = await patchItem(token, listId, item.id, { status: "WATCHING" });
      expect(watching.json().item.watchedAt).toBeNull();
    });

    it("Verschieben behält watchedAt (mit und ohne gleichen Status)", async () => {
      const token = await register(alice);
      const source = await defaultListId(token);
      const target = await createList(token, "Später");
      const third = await createList(token, "Archiv");
      await createTitle(1);
      const item = (await addItem(token, source, "movie-1", "WATCHED")).json().item;
      const fixed = new Date("2026-02-02T08:30:00.000Z");
      await prisma.watchlistItem.update({ where: { id: item.id }, data: { watchedAt: fixed } });

      const moved = await patchItem(token, source, item.id, { watchlistId: target });
      expect(moved.statusCode).toBe(200);
      expect(moved.json().item).toMatchObject({
        watchlistId: target,
        status: "WATCHED",
        watchedAt: fixed.toISOString(),
      });

      const movedSameStatus = await patchItem(token, target, item.id, {
        watchlistId: third,
        status: "WATCHED",
      });
      expect(movedSameStatus.json().item.watchedAt).toBe(fixed.toISOString());
      expect(await storedWatchedAt(item.id)).toEqual(fixed);

      // Verschieben mit Wechsel weg von WATCHED löscht den Zeitpunkt.
      const movedPlanned = await patchItem(token, third, item.id, {
        watchlistId: source,
        status: "PLANNED",
      });
      expect(movedPlanned.json().item).toMatchObject({ watchlistId: source, watchedAt: null });
    });
  });
});
