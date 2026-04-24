import { PrismaClient } from '@prisma/client';
import { SalesMetricsService } from './common/sales-metrics.service';

const prisma = new PrismaClient();
const metrics = new SalesMetricsService();

async function main() {
  const record = await prisma.salesRecord.findFirst();
  if (!record) {
    console.log("No sales records found.");
    process.exit(0);
  }
  
  const tenantId = record.tenantId;
  console.log("Testing with tenantId:", tenantId);
  
  const records = await prisma.salesRecord.findMany({
    where: { tenantId },
    include: { categories: true },
  });
  
  console.log("Fetched", records.length, "records");

  try {
    const monthly = metrics.buildMonthlyBreakdown(records);
    console.log("Monthly Breakdown OK. Count:", monthly.length);
  } catch (e) {
    console.error("Monthly error:", e);
  }

  try {
    const categories = metrics.buildCategoryDistribution(records);
    console.log("Category Distribution OK. Count:", categories.length);
  } catch (e) {
    console.error("Categories error:", e);
  }

  try {
    const trends = metrics.buildCategoryTrends(records);
    console.log("Category Trends OK. Count:", trends.length);
  } catch (e) {
    console.error("Trends error:", e);
  }

  console.log("Success.");
}

main().catch(console.error).finally(() => prisma.$disconnect());
