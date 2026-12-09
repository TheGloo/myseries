import { hash } from "@node-rs/argon2";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/** Nur für lokale Entwicklung. Gleiche Argon2id-Parameter wie in apps/api. */
const SEED_PASSWORD = "testpasswort";

async function main(): Promise<void> {
  const passwordHash = await hash(SEED_PASSWORD, {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  const user = await prisma.user.upsert({
    where: { email: "test@myseries.local" },
    update: { username: "testuser", passwordHash },
    create: {
      email: "test@myseries.local",
      username: "testuser",
      displayName: "Testuser",
      passwordHash,
    },
  });

  // Standardliste wie bei der Registrierung (idempotent).
  const hasDefault = await prisma.watchlist.count({ where: { userId: user.id, isDefault: true } });
  if (hasDefault === 0) {
    await prisma.watchlist.upsert({
      where: { userId_name: { userId: user.id, name: "Meine Watchlist" } },
      update: { isDefault: true },
      create: { userId: user.id, name: "Meine Watchlist", isDefault: true },
    });
  }

  console.log(
    `Seed abgeschlossen: ${user.displayName} @${user.username} <${user.email}> (${user.id})`,
  );
}

main()
  .catch((error: unknown) => {
    console.error("Seed fehlgeschlagen:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
