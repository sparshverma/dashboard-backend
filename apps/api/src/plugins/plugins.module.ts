import { Module } from "@nestjs/common";
import { PluginsController } from "./plugins.controller";
import { AnalyticsService } from "../common/analytics.service";
import { SalesSyncService } from "../common/sales-sync.service";
import { SalesMetricsService } from "../common/sales-metrics.service";
import { SalesForecastService } from "../common/sales-forecast.service";

@Module({
  controllers: [PluginsController],
  providers: [AnalyticsService, SalesSyncService, SalesMetricsService, SalesForecastService],
})
export class PluginsModule {}
