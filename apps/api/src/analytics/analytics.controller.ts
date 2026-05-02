import { Controller, Get, Req, UseGuards, Logger } from "@nestjs/common";
import { AnalyticsService } from "./analytics.service";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";
import { TenantRequest } from "../common/tenant-context";
import { okEnvelope, errEnvelope } from "../common/analytics-envelope";
import { v4 as uuidv4 } from "uuid";

@Controller("analytics")
@UseGuards(JwtAuthGuard, RolesGuard)
export class AnalyticsController {
  private readonly logger = new Logger(AnalyticsController.name);

  constructor(private readonly analytics: AnalyticsService) {}

  @Get("sales-trend")
  @Roles("owner", "admin", "member")
  async getSalesTrend(@Req() req: TenantRequest) {
    const reqId = uuidv4();
    try {
      this.logger.log(`[${reqId}] GET sales-trend for ${req.tenantId}`);
      return okEnvelope("sales-trend", await this.analytics.getSalesTrend(req.tenantId));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Failed to fetch sales trend";
      this.logger.error(`[${reqId}] Failed Sales Trend | ${msg}`, e instanceof Error ? e.stack : undefined);
      return errEnvelope("sales-trend", "DATA_UNAVAILABLE", msg, reqId);
    }
  }

  @Get("sales-forecast")
  @Roles("owner", "admin", "member")
  async getSalesForecast(@Req() req: TenantRequest) {
    const reqId = uuidv4();
    try {
      this.logger.log(`[${reqId}] GET sales-forecast for ${req.tenantId}`);
      return okEnvelope("sales-forecast", await this.analytics.getSalesForecast(req.tenantId));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Failed to fetch sales forecast";
      this.logger.error(`[${reqId}] Failed Sales Forecast | ${msg}`, e instanceof Error ? e.stack : undefined);
      return errEnvelope("sales-forecast", "DATA_UNAVAILABLE", msg, reqId);
    }
  }

  @Get("hiring-funnel")
  @Roles("owner", "admin", "member")
  async getHiringFunnel(@Req() req: TenantRequest) {
    const reqId = uuidv4();
    try {
      this.logger.log(`[${reqId}] GET hiring-funnel for ${req.tenantId}`);
      return okEnvelope("hiring-funnel", await this.analytics.getHiringFunnel(req.tenantId));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Failed to fetch hiring funnel";
      this.logger.error(`[${reqId}] Failed Hiring Funnel | ${msg}`, e instanceof Error ? e.stack : undefined);
      return errEnvelope("hiring-funnel", "DATA_UNAVAILABLE", msg, reqId);
    }
  }

  @Get("recommendations")
  @Roles("owner", "admin", "member")
  async getRecommendations(@Req() req: TenantRequest) {
    const reqId = uuidv4();
    try {
      this.logger.log(`[${reqId}] GET recommendations for ${req.tenantId}`);
      return okEnvelope("recommendations", await this.analytics.getRecommendations(req.tenantId));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Failed to fetch recommendations";
      this.logger.error(`[${reqId}] Failed Recommendations | ${msg}`, e instanceof Error ? e.stack : undefined);
      return errEnvelope("recommendations", "DATA_UNAVAILABLE", msg, reqId);
    }
  }
}
