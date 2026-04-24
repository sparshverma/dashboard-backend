import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { SalesService } from './sales/sales.service';
import { PrismaService } from './prisma/prisma.service';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const salesService = app.get(SalesService);
  const prisma = app.get(PrismaService);
  
  // Find any tenant ID that has sales
  const record = await prisma.salesRecord.findFirst();
  if (!record) {
    console.log("No sales records found.");
    await app.close();
    return;
  }
  
  const tenantId = record.tenantId;
  console.log("Testing with tenantId:", tenantId);
  
  try {
    const monthly = await salesService.monthly(tenantId);
    console.log("Monthly Breakdown OK. Count:", monthly.length);
    console.log("Sample:", monthly[0]);
  } catch (e) {
    console.error("Monthly error:", e);
  }

  try {
    const categories = await salesService.categoryDistribution(tenantId);
    console.log("Category Distribution OK. Count:", categories.length);
  } catch (e) {
    console.error("Categories error:", e);
  }

  try {
    const trends = await salesService.categoryTrends(tenantId);
    console.log("Category Trends OK. Count:", trends.length);
  } catch (e) {
    console.error("Trends error:", e);
  }

  await app.close();
}

bootstrap();
