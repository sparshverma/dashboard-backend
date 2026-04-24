import { Module } from "@nestjs/common";
import { AnalyticsService } from "./analytics.service";
import { AnalyticsController } from "./analytics.controller";
import { PrismaModule } from "../prisma/prisma.module";
import { SalesSyncService } from "../common/sales-sync.service";
import { GoogleSheetsSalesConnector } from "../common/sales-connectors";
import { SalesMetricsService } from "../common/sales-metrics.service";
import { SalesForecastService } from "../common/sales-forecast.service";
import { AnalyticsService as SharedAnalyticsService } from "../common/analytics.service";
import { AiModule } from "../ai/ai.module";

@Module({
  imports: [PrismaModule, AiModule],
  providers: [AnalyticsService, SharedAnalyticsService, SalesSyncService, GoogleSheetsSalesConnector, SalesMetricsService, SalesForecastService],
  controllers: [AnalyticsController],
  exports: [AnalyticsService, SharedAnalyticsService],
})
export class AnalyticsModule {}
