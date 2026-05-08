import { Body, Controller, Get, Header, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import { IsArray, IsNumber, IsString, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { Response } from "express";
import { TenantRequest } from "../common/tenant-context";
import { SalesService } from "./sales.service";
import { IngestionService } from "../common/ingestion.service";
import { DiagnosticsService } from "../common/diagnostics.service";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";

class SalesLeadDto {
  @IsString()
  source!: string;

  @IsString()
  externalId!: string;

  @IsString()
  companyName!: string;

  @IsNumber()
  valueEstimate!: number;

  @IsString()
  status!: "new" | "contacted" | "qualified" | "won" | "lost";
}

class IngestSalesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SalesLeadDto)
  leads!: SalesLeadDto[];
}

@Controller("sales")
@UseGuards(JwtAuthGuard, RolesGuard)
export class SalesController {
  constructor(
    private readonly sales: SalesService,
    private readonly ingestion: IngestionService,
    private readonly diagnostics: DiagnosticsService,
  ) {}

  @Get("diagnostics")
  @Roles("owner", "admin", "member")
  diagnose(@Req() req: TenantRequest) {
    return this.diagnostics.buildReport(req.tenantId, "sales");
  }

  @Post("ingest")
  @Roles("owner", "admin")
  ingest(@Req() req: TenantRequest, @Body() dto: IngestSalesDto) {
    return this.sales.ingest(req.tenantId, dto.leads);
  }

  @Get("trends")
  @Roles("owner", "admin", "member")
  trends(@Req() req: TenantRequest) {
    return this.sales.trends(req.tenantId);
  }

  @Get("top")
  @Roles("owner", "admin", "member")
  top(@Req() req: TenantRequest) {
    return this.sales.topLeads(req.tenantId);
  }

  @Get("analytics")
  @Roles("owner", "admin", "member")
  analytics(
    @Req() req: TenantRequest,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("status") status?: string,
    @Query("segment") segment?: string,
  ) {
    return this.sales.analytics(req.tenantId, { dateFrom, dateTo, status, segment });
  }

  @Get("jobs")
  @Roles("owner", "admin")
  jobs(@Req() req: TenantRequest) {
    return this.ingestion.getJobs(req.tenantId, "sales");
  }

  @Get("jobs/stats")
  @Roles("owner", "admin")
  jobStats(@Req() req: TenantRequest) {
    return this.ingestion.getJobStats(req.tenantId);
  }

  @Get("export")
  @Roles("owner", "admin")
  async exportData(
    @Req() req: TenantRequest,
    @Res() res: Response,
    @Query("format") format: "csv" | "json" = "csv",
  ) {
    const result = await this.sales.exportData(req.tenantId, format);
    const ext = format === "csv" ? "csv" : "json";
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="sales-export.${ext}"`);
    res.send(result.data);
  }

  // ── Transactional Sales Record Endpoints ──────────────────────────────

  @Get("products")
  @Roles("owner", "admin", "member")
  @Header("Cache-Control", "private, max-age=300, stale-while-revalidate=600")
  products(@Req() req: TenantRequest) {
    return this.sales.products(req.tenantId);
  }

  @Get("channels")
  @Roles("owner", "admin", "member")
  @Header("Cache-Control", "private, max-age=300, stale-while-revalidate=600")
  channels(@Req() req: TenantRequest) {
    return this.sales.channels(req.tenantId);
  }

  @Get("daily")
  @Roles("owner", "admin", "member")
  @Header("Cache-Control", "private, max-age=60, stale-while-revalidate=300")
  daily(
    @Req() req: TenantRequest,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("product") product?: string,
    @Query("channel") channel?: string,
  ) {
    return this.sales.daily(req.tenantId, { dateFrom, dateTo, product, channel });
  }

  @Get("monthly")
  @Roles("owner", "admin", "member")
  @Header("Cache-Control", "private, max-age=60, stale-while-revalidate=300")
  monthly(
    @Req() req: TenantRequest,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("product") product?: string,
    @Query("channel") channel?: string,
  ) {
    return this.sales.monthly(req.tenantId, { dateFrom, dateTo, product, channel });
  }

  @Get("categories")
  @Roles("owner", "admin", "member")
  @Header("Cache-Control", "private, max-age=60, stale-while-revalidate=300")
  categories(
    @Req() req: TenantRequest,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("product") product?: string,
    @Query("channel") channel?: string,
  ) {
    return this.sales.categoryDistribution(req.tenantId, { dateFrom, dateTo, product, channel });
  }

  @Get("categories/trends")
  @Roles("owner", "admin", "member")
  @Header("Cache-Control", "private, max-age=60, stale-while-revalidate=300")
  categoryTrends(
    @Req() req: TenantRequest,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("product") product?: string,
    @Query("channel") channel?: string,
  ) {
    return this.sales.categoryTrends(req.tenantId, { dateFrom, dateTo, product, channel });
  }

  @Get("insights")
  @Roles("owner", "admin", "member")
  insights(
    @Req() req: TenantRequest,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("preset") preset?: string,
  ) {
    return this.sales.insights(req.tenantId, { dateFrom, dateTo, preset });
  }

  @Get("schema")
  @Roles("owner", "admin", "member")
  @Header("Cache-Control", "private, max-age=300, stale-while-revalidate=600")
  schema(@Req() req: TenantRequest) {
    return this.sales.schema(req.tenantId);
  }
}
