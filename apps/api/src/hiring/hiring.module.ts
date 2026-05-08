import { Module } from "@nestjs/common";
import { HiringController } from "./hiring.controller";
import { HiringService } from "./hiring.service";
import { IngestionService } from "../common/ingestion.service";
import { AuditModule } from "../audit/audit.module";
import { DiagnosticsService } from "../common/diagnostics.service";
import { AnalyticsCacheService } from "../common/analytics-cache.service";
import { HiringSchedulerService } from "../common/hiring-scheduler.service";
import { PrismaModule } from "../prisma/prisma.module";

@Module({
  imports: [AuditModule, PrismaModule],
  controllers: [HiringController],
  providers: [HiringService, IngestionService, DiagnosticsService, AnalyticsCacheService, HiringSchedulerService],
})
export class HiringModule {}
