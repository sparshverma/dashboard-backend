import { Controller, Get, Req, UseGuards, Logger } from "@nestjs/common";
import { AnalyticsService } from "./analytics.service";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";
import { TenantRequest } from "../common/tenant-context";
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
      return await this.analytics.getSalesTrend(req.tenantId);
    } catch (e: any) {
      this.logger.error(`[${reqId}] Failed Sales Trend | Code: ${e.code} | Msg: ${e.message}`, e.stack);
      return { 
        ok: false, 
        partial: true, 
        sourceKey: "sales-trend",
        errorCode: "DATA_UNAVAILABLE",
        message: e.message || "Failed to fetch sales trend"
      };
    }
  }

  @Get("sales-forecast")
  @Roles("owner", "admin", "member")
  async getSalesForecast(@Req() req: TenantRequest) {
    const reqId = uuidv4();
    try {
      this.logger.log(`[${reqId}] GET sales-forecast for ${req.tenantId}`);
      return await this.analytics.getSalesForecast(req.tenantId);
    } catch (e: any) {
      this.logger.error(`[${reqId}] Failed Sales Forecast | Code: ${e.code} | Msg: ${e.message}`, e.stack);
      return { 
        ok: false, 
        partial: true, 
        sourceKey: "sales-forecast",
        errorCode: "DATA_UNAVAILABLE",
        message: e.message || "Failed to fetch sales forecast"
      };
    }
  }

  @Get("hiring-funnel")
  @Roles("owner", "admin", "member")
  async getHiringFunnel(@Req() req: TenantRequest) {
    const reqId = uuidv4();
    try {
      this.logger.log(`[${reqId}] GET hiring-funnel for ${req.tenantId}`);
      return await this.analytics.getHiringFunnel(req.tenantId);
    } catch (e: any) {
      this.logger.error(`[${reqId}] Failed Hiring Funnel | Code: ${e.code} | Msg: ${e.message}`, e.stack);
      return { 
        ok: false, 
        partial: true, 
        sourceKey: "hiring-funnel",
        errorCode: "DATA_UNAVAILABLE",
        message: e.message || "Failed to fetch hiring funnel"
      };
    }
  }

  @Get("recommendations")
  @Roles("owner", "admin", "member")
  async getRecommendations(@Req() req: TenantRequest) {
    const reqId = uuidv4();
    try {
      this.logger.log(`[${reqId}] GET recommendations for ${req.tenantId}`);
      return await this.analytics.getRecommendations(req.tenantId);
    } catch (e: any) {
      this.logger.error(`[${reqId}] Failed Recommendations | Code: ${e.code} | Msg: ${e.message}`, e.stack);
      return { 
        ok: false, 
        partial: true, 
        sourceKey: "recommendations",
        errorCode: "DATA_UNAVAILABLE",
        message: e.message || "Failed to fetch recommendations"
      };
    }
  }
}
