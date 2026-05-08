import { Module } from "@nestjs/common";
import { SalesController } from "./sales.controller";
import { SalesService } from "./sales.service";
import { IngestionService } from "../common/ingestion.service";
import { AuditModule } from "../audit/audit.module";
import { AiModule } from "../ai/ai.module";
import { SalesSyncService } from "../common/sales-sync.service";
import { GoogleSheetsSalesConnector } from "../common/sales-connectors";
import { SalesSchedulerService } from "../common/sales-scheduler.service";
import { SalesMetricsService } from "../common/sales-metrics.service";
import { SalesForecastService } from "../common/sales-forecast.service";
import { DiagnosticsService } from "../common/diagnostics.service";
import { AnalyticsCacheService } from "../common/analytics-cache.service";

@Module({
  imports: [AuditModule, AiModule],
  controllers: [SalesController],
  providers: [SalesService, IngestionService, SalesSyncService, GoogleSheetsSalesConnector, SalesSchedulerService, SalesMetricsService, SalesForecastService, DiagnosticsService, AnalyticsCacheService],
})
export class SalesModule {}
