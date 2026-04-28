import { Controller, Get, Post, Query, Req, UseGuards, Logger } from "@nestjs/common";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";
import { TenantRequest } from "../common/tenant-context";
import { AnalyticsService } from "../common/analytics.service";
import { v4 as uuidv4 } from "uuid";
import { PrismaService } from "../prisma/prisma.service";

@Controller("plugins")
@UseGuards(JwtAuthGuard, RolesGuard)
export class PluginsController {
  private readonly logger = new Logger(PluginsController.name);

  constructor(
    private readonly analytics: AnalyticsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  @Roles("owner", "admin", "member")
  async list(@Req() req: TenantRequest) {
    const jobs = await this.prisma.ingestionJob.findMany({
      where: {
        tenantId: req.tenantId,
        plugin: { in: ["sales", "hiring"] },
      },
      orderBy: { createdAt: "desc" },
    });

    const getStatus = (pluginMode: string) => {
      const pluginJobs = jobs.filter((j) => j.plugin === pluginMode);
      if (!pluginJobs.length) return null;

      const latest = pluginJobs[0];
      const success = pluginJobs.find((j) => j.status === "completed" || j.status === "partial");

      let errorCode = latest.status === "failed" ? "SYNC_UNKNOWN" : null;
      let message = latest.errorMessage || null;

      if (latest.status === "failed" && latest.errorMessage && latest.errorMessage.includes("|")) {
        const parts = latest.errorMessage.split("|");
        errorCode = parts[0];
        message = parts.slice(1).join("|");
      }

      return {
        lastAttemptAt: latest.startedAt?.toISOString() ?? latest.createdAt.toISOString(),
        lastSuccessAt: success?.completedAt?.toISOString() ?? null,
        errorCode,
        message,
        importedCount: latest.processed || latest.totalItems || 0,
      };
    };

    return [
      {
        key: "sales",
        name: "Sales Data",
        status: "active",
        description: "CRM and lead pipeline data ingestion",
        configurable: true,
        syncStatus: getStatus("sales"),
      },
      {
        key: "hiring",
        name: "Hiring Data",
        status: "active",
        description: "Google Sheets applicant sync",
        configurable: true,
        syncStatus: getStatus("hiring"),
      },
    ];
  }

  @Post("analytics/refresh/sales")
  @Roles("owner", "admin")
  async refreshSales(@Req() req: TenantRequest) {
    const reqId = uuidv4();
    try {
      this.logger.log(`[${reqId}] Starting partial refresh (Sales) for tenant: ${req.tenantId}`);
      return await this.analytics.refreshSalesAggregates(req.tenantId);
    } catch (e: any) {
      this.logger.error(`[${reqId}] Failed Sales refresh for tenant: ${req.tenantId} | PrismaCode: ${e.code || "N/A"} | Msg: ${e.message}`, e.stack);
      return { 
        ok: false, 
        sourceKey: "sales", 
        imported: 0, 
        errorCode: "SYNC_FAILED", 
        message: e.message || "Unknown error during refresh" 
      };
    }
  }

  @Post("analytics/refresh/hiring")
  @Roles("owner", "admin")
  async refreshHiring(@Req() req: TenantRequest) {
    const reqId = uuidv4();
    try {
      this.logger.log(`[${reqId}] Starting partial refresh (Hiring) for tenant: ${req.tenantId}`);
      return await this.analytics.refreshHiringAggregates(req.tenantId);
    } catch (e: any) {
      this.logger.error(`[${reqId}] Failed Hiring refresh for tenant: ${req.tenantId} | PrismaCode: ${e.code || "N/A"} | Msg: ${e.message}`, e.stack);
      return { 
        ok: false, 
        sourceKey: "hiring", 
        imported: 0, 
        errorCode: "SYNC_FAILED", 
        message: e.message || "Unknown error during refresh" 
      };
    }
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
