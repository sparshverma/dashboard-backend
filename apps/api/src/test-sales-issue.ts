import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Fetching sales records for demo-tenant");
  const records = await prisma.salesRecord.findMany({
    where: { tenantId: "demo-tenant" },
    include: { categories: true },
  });

  console.log("Total records found:", records.length);
  if (records.length > 0) {
    console.log("Sample record:", JSON.stringify(records[0], null, 2));
  } else {
    // Check if there are ANY records in the DB
    const anyRecords = await prisma.salesRecord.count();
    console.log("Total records in DB across all tenants:", anyRecords);
    
    const tenants = await prisma.salesRecord.groupBy({
      by: ["tenantId"],
      _count: true
    });
    console.log("Tenants with records:", tenants);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
