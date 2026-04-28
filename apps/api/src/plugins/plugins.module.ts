import { Module } from "@nestjs/common";
import { PluginsController } from "./plugins.controller";
import { AnalyticsService } from "../common/analytics.service";
import { SalesSyncService } from "../common/sales-sync.service";
import { SalesMetricsService } from "../common/sales-metrics.service";
import { SalesForecastService } from "../common/sales-forecast.service";
import { GoogleSheetsSalesConnector } from "../common/sales-connectors";
import { IngestionService } from "../common/ingestion.service";
import { AuditModule } from "../audit/audit.module";

@Module({
  imports: [AuditModule],
  controllers: [PluginsController],
  providers: [AnalyticsService, SalesSyncService, GoogleSheetsSalesConnector, SalesMetricsService, SalesForecastService, IngestionService],
})
export class PluginsModule {}
