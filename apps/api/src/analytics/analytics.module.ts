import { Module } from "@nestjs/common";
import { AnalyticsService } from "./analytics.service";
import { AnalyticsController } from "./analytics.controller";
import { PrismaModule } from "../prisma/prisma.module";
import { SalesSyncService } from "../common/sales-sync.service";
import { GoogleSheetsSalesConnector, HubspotSalesConnector, SalesforceSalesConnector } from "../common/sales-connectors";
import { SalesConnectorFactory } from "../common/sales-connector-factory";
import { SalesMetricsService } from "../common/sales-metrics.service";
import { SalesForecastService } from "../common/sales-forecast.service";
import { AnalyticsService as SharedAnalyticsService } from "../common/analytics.service";
import { AiModule } from "../ai/ai.module";
import { AuditModule } from "../audit/audit.module";
import { IngestionService } from "../common/ingestion.service";

@Module({
  imports: [PrismaModule, AiModule, AuditModule],
  providers: [
    AnalyticsService,
    SharedAnalyticsService,
    SalesSyncService,
    GoogleSheetsSalesConnector,
    HubspotSalesConnector,
    SalesforceSalesConnector,
    SalesConnectorFactory,
    SalesMetricsService,
    SalesForecastService,
    IngestionService,
  ],
  controllers: [AnalyticsController],
  exports: [AnalyticsService, SharedAnalyticsService],
})
export class AnalyticsModule {}
