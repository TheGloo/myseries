import { getPrisma } from "@myseries/db";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { AVATAR_MAX_BYTES } from "./image.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const WEBP = Buffer.concat([
  Buffer.from("RIFF"),
  Buffer.from([4, 0, 0, 0]),
  Buffer.from("WEBPVP8 "),
]);

let app: FastifyInstance;

function send(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: unknown,
  token?: string,
) {
  return app.inject({
    method,
    url,
    headers: { origin: WEB_URL, "content-type": "application/json" },
    payload: payload === undefined ? undefined : JSON.stringify(payload),
    cookies: token === undefined ? {} : { [SESSION_COOKIE_NAME]: token },
  });
}

async function register(username: string): Promise<{ token: string; id: string }> {
  const response = await send("POST", "/auth/register", {
    email: `${username}@example.com`,
    username,
    password: "sehr-geheimes-passwort",
  });
  expect(response.statusCode).toBe(201);
  const token = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)?.value ?? "";
  return { token, id: response.json().user.id as string };
}

function upload(image: Buffer | string, token?: string) {
  return send(
    "PUT",
    "/me/avatar",
    { image: typeof image === "string" ? image : image.toString("base64") },
    token,
  );
}

describe.skipIf(!dbReady)("Profilbild /me/avatar und /avatars/:userId (mit Test-DB)", () => {
  beforeEach(async () => {
    await resetDatabase();
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("verlangt eine Session für Upload und Löschen", async () => {
    expect((await upload(PNG)).statusCode).toBe(401);
    expect((await send("DELETE", "/me/avatar")).statusCode).toBe(401);
  });

  it("speichert das Bild, setzt avatarUrl und liefert es aus", async () => {
    const alice = await register("alice");
    const response = await upload(PNG, alice.token);
    expect(response.statusCode).toBe(200);
    const avatarUrl = response.json().user.avatarUrl as string;
    expect(avatarUrl).toMatch(new RegExp(`^/api/avatars/${alice.id}\\?v=[a-z0-9]+$`));

    const image = await app.inject({ method: "GET", url: avatarUrl.replace(/^\/api/, "") });
    expect(image.statusCode).toBe(200);
    expect(image.headers["content-type"]).toBe("image/png");
    expect(image.headers["x-content-type-options"]).toBe("nosniff");
    expect(image.rawPayload.equals(PNG)).toBe(true);
  });

  it("ersetzt ein bestehendes Bild mit neuer Version", async () => {
    const alice = await register("alice");
    const first = (await upload(PNG, alice.token)).json().user.avatarUrl as string;
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await upload(WEBP, alice.token);
    expect(second.statusCode).toBe(200);
    expect(second.json().user.avatarUrl).not.toBe(first);

    const image = await app.inject({ method: "GET", url: `/avatars/${alice.id}` });
    expect(image.headers["content-type"]).toBe("image/webp");
    expect(await prisma.userAvatar.count()).toBe(1);
  });

  it.each([
    ["kein Bild", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>")],
    ["leer", ""],
    ["kein Base64", "@@@"],
    ["zu gross", Buffer.concat([PNG, Buffer.alloc(AVATAR_MAX_BYTES)])],
  ])("weist ungültige Bilder ab (%s)", async (_label, image) => {
    const alice = await register("alice");
    const response = await upload(image, alice.token);
    expect([400, 413]).toContain(response.statusCode);
    expect(await prisma.userAvatar.count()).toBe(0);
  });

  it("DELETE entfernt Bild und avatarUrl", async () => {
    const alice = await register("alice");
    await upload(PNG, alice.token);
    const response = await send("DELETE", "/me/avatar", undefined, alice.token);
    expect(response.statusCode).toBe(200);
    expect(response.json().user.avatarUrl).toBeNull();
    expect((await app.inject({ method: "GET", url: `/avatars/${alice.id}` })).statusCode).toBe(404);
  });

  it("eine Avatar-URL über PATCH /me/profile ersetzt das hochgeladene Bild", async () => {
    const alice = await register("alice");
    await upload(PNG, alice.token);
    const response = await send(
      "PATCH",
      "/me/profile",
      { avatarUrl: "https://example.com/a.png" },
      alice.token,
    );
    expect(response.json().user.avatarUrl).toBe("https://example.com/a.png");
    expect(await prisma.userAvatar.count()).toBe(0);
  });

  it("liefert 404 für User ohne Bild", async () => {
    const alice = await register("alice");
    expect((await app.inject({ method: "GET", url: `/avatars/${alice.id}` })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/avatars/unbekannt" })).statusCode).toBe(404);
  });

  it("löscht das Bild mit dem Konto", async () => {
    const alice = await register("alice");
    await upload(PNG, alice.token);
    await prisma.user.delete({ where: { id: alice.id } });
    expect(await prisma.userAvatar.count()).toBe(0);
  });
});
