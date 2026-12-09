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
