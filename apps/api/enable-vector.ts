import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Enabling pgvector extension on the database...");
  await prisma.$executeRawUnsafe("CREATE EXTENSION IF NOT EXISTS vector;");
  console.log("pgvector extension enabled successfully!");
}

main()
  .catch((err) => {
    console.error("Failed to enable pgvector extension:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
