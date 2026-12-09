import { FriendshipStatus, getPrisma, Visibility } from "@myseries/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { VISIBILITY_AREAS, areFriends, canView, friendshipPair } from "./visibility.js";

const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

async function createUser(username: string) {
  return prisma.user.create({
    data: {
      email: `${username}@example.com`,
      username,
      displayName: username,
      passwordHash: "!",
    },
  });
}

async function befriend(requesterId: string, addresseeId: string, status: FriendshipStatus) {
  await prisma.friendship.create({
    data: {
      requesterId,
      addresseeId,
      ...friendshipPair(requesterId, addresseeId),
      status,
      respondedAt: status === FriendshipStatus.PENDING ? null : new Date(),
    },
  });
}

describe.skipIf(!dbReady)("canView und areFriends (mit Test-DB)", () => {
  let owner: { id: string };
  let viewer: { id: string };

  beforeEach(async () => {
    await resetDatabase();
    owner = await createUser("owner");
    viewer = await createUser("viewer");
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function viewAll(viewerId: string | null) {
    return Promise.all(VISIBILITY_AREAS.map((area) => canView(prisma, viewerId, owner.id, area)));
  }

  it("ACCEPTED-Freund sieht FRIENDS-Bereiche (beide Richtungen)", async () => {
    await befriend(viewer.id, owner.id, FriendshipStatus.ACCEPTED);
    expect(await areFriends(prisma, viewer.id, owner.id)).toBe(true);
    expect(await areFriends(prisma, owner.id, viewer.id)).toBe(true);
    expect(await viewAll(viewer.id)).toEqual([true, true, true]);
  });

  it("ACCEPTED-Freund sieht keinen Bereich mit NOBODY", async () => {
    await befriend(owner.id, viewer.id, FriendshipStatus.ACCEPTED);
    await prisma.user.update({
      where: { id: owner.id },
      data: { statsVisibility: Visibility.NOBODY },
    });
    expect(await viewAll(viewer.id)).toEqual([true, true, false]);
  });

  it.each([FriendshipStatus.PENDING, FriendshipStatus.DECLINED])(
    "%s zählt nicht als Freundschaft",
    async (status) => {
      await befriend(viewer.id, owner.id, status);
      expect(await areFriends(prisma, viewer.id, owner.id)).toBe(false);
      expect(await viewAll(viewer.id)).toEqual([false, false, false]);
    },
  );

  it("Fremder sieht bei Defaults (FRIENDS) nichts, bei PUBLIC alles", async () => {
    expect(await areFriends(prisma, viewer.id, owner.id)).toBe(false);
    expect(await viewAll(viewer.id)).toEqual([false, false, false]);

    await prisma.user.update({
      where: { id: owner.id },
      data: {
        profileVisibility: Visibility.PUBLIC,
        watchlistVisibility: Visibility.PUBLIC,
        statsVisibility: Visibility.PUBLIC,
      },
    });
    expect(await viewAll(viewer.id)).toEqual([true, true, true]);
    expect(await viewAll(null)).toEqual([true, true, true]);
  });

  it("anonym sieht bei Defaults nichts", async () => {
    expect(await viewAll(null)).toEqual([false, false, false]);
  });

  it("Eigentümer sieht auch bei NOBODY alles", async () => {
    await prisma.user.update({
      where: { id: owner.id },
      data: {
        profileVisibility: Visibility.NOBODY,
        watchlistVisibility: Visibility.NOBODY,
        statsVisibility: Visibility.NOBODY,
      },
    });
    expect(
      await Promise.all(VISIBILITY_AREAS.map((area) => canView(prisma, owner.id, owner.id, area))),
    ).toEqual([true, true, true]);
  });

  it("unbekannter Eigentümer liefert false", async () => {
    expect(await canView(prisma, viewer.id, "gibt-es-nicht", "profile")).toBe(false);
    expect(await canView(prisma, null, "gibt-es-nicht", "profile")).toBe(false);
  });

  it("verhindert ein zweites Friendship pro Paar (auch in Gegenrichtung)", async () => {
    await befriend(viewer.id, owner.id, FriendshipStatus.PENDING);
    await expect(befriend(owner.id, viewer.id, FriendshipStatus.PENDING)).rejects.toThrow();
  });

  it("löscht Friendships mit dem User (onDelete Cascade)", async () => {
    await befriend(viewer.id, owner.id, FriendshipStatus.ACCEPTED);
    await prisma.user.delete({ where: { id: viewer.id } });
    expect(await prisma.friendship.count()).toBe(0);
  });
});
