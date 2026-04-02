import { Module } from "@nestjs/common";
import { PluginsController } from "./plugins.controller";
import { AnalyticsService } from "../common/analytics.service";

@Module({
  controllers: [PluginsController],
  providers: [AnalyticsService],
})
export class PluginsModule {}
