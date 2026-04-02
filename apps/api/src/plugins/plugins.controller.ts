import { Controller, Get, Post, Query, Req, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";
import { TenantRequest } from "../common/tenant-context";
import { AnalyticsService } from "../common/analytics.service";

@Controller("plugins")
@UseGuards(JwtAuthGuard, RolesGuard)
export class PluginsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get()
  @Roles("owner", "admin", "member")
  list() {
    return [
      { key: "sales", name: "Sales Data", status: "active", description: "CRM and lead pipeline data ingestion", configurable: true },
      { key: "hiring", name: "Hiring Data", status: "active", description: "Google Sheets applicant sync", configurable: true },
    ];
  }

  @Post("analytics/refresh/sales")
  @Roles("owner", "admin")
  refreshSales(@Req() req: TenantRequest) {
    return this.analytics.refreshSalesAggregates(req.tenantId);
  }

  @Post("analytics/refresh/hiring")
  @Roles("owner", "admin")
  refreshHiring(@Req() req: TenantRequest) {
    return this.analytics.refreshHiringAggregates(req.tenantId);
  }

  @Get("analytics/sales")
  @Roles("owner", "admin", "member")
  salesAggregates(
    @Req() req: TenantRequest,
    @Query("periodFrom") periodFrom?: string,
    @Query("periodTo") periodTo?: string,
    @Query("status") status?: string,
    @Query("source") source?: string,
  ) {
    return this.analytics.getSalesAggregates(req.tenantId, { periodFrom, periodTo, status, source });
  }

  @Get("analytics/hiring")
  @Roles("owner", "admin", "member")
  hiringAggregates(
    @Req() req: TenantRequest,
    @Query("periodFrom") periodFrom?: string,
    @Query("periodTo") periodTo?: string,
    @Query("stage") stage?: string,
    @Query("source") source?: string,
  ) {
    return this.analytics.getHiringAggregates(req.tenantId, { periodFrom, periodTo, stage, source });
  }
}
