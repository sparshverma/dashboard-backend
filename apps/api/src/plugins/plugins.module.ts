import { Module } from "@nestjs/common";
import { PluginsController } from "./plugins.controller";
import { AnalyticsService } from "../common/analytics.service";
import { SalesSyncService } from "../common/sales-sync.service";
import { SalesMetricsService } from "../common/sales-metrics.service";
import { SalesForecastService } from "../common/sales-forecast.service";
import { GoogleSheetsSalesConnector } from "../common/sales-connectors";

@Module({
  controllers: [PluginsController],
  providers: [AnalyticsService, SalesSyncService, GoogleSheetsSalesConnector, SalesMetricsService, SalesForecastService],
})
export class PluginsModule {}
