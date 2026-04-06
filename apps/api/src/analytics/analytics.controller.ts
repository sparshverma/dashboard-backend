import { Controller, Get, Req, UseGuards } from "@nestjs/common";
import { AnalyticsService } from "./analytics.service";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";
import { TenantRequest } from "../common/tenant-context";

@Controller("analytics")
@UseGuards(JwtAuthGuard, RolesGuard)
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get("sales-trend")
  @Roles("owner", "admin", "member")
  getSalesTrend(@Req() req: TenantRequest) {
    return this.analytics.getSalesTrend(req.tenantId);
  }

  @Get("sales-forecast")
  @Roles("owner", "admin", "member")
  getSalesForecast(@Req() req: TenantRequest) {
    return this.analytics.getSalesForecast(req.tenantId);
  }

  @Get("hiring-funnel")
  @Roles("owner", "admin", "member")
  getHiringFunnel(@Req() req: TenantRequest) {
    return this.analytics.getHiringFunnel(req.tenantId);
  }

  @Get("recommendations")
  @Roles("owner", "admin", "member")
  getRecommendations(@Req() req: TenantRequest) {
    return this.analytics.getRecommendations(req.tenantId);
  }
}
