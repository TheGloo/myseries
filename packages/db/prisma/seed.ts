import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const user = await prisma.user.upsert({
    where: { email: "test@myseries.local" },
    update: {},
    create: {
      email: "test@myseries.local",
      displayName: "Testuser",
    },
  });

  console.log(`Seed abgeschlossen: ${user.displayName} <${user.email}> (${user.id})`);
}

main()
  .catch((error: unknown) => {
    console.error("Seed fehlgeschlagen:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
