import { Body, Controller, Get, Header, Post, Query, Req, Res, UseGuards, Logger } from "@nestjs/common";
import { IsArray, IsOptional, IsString, ValidateNested } from "class-validator";
import { Type } from "class-transformer";
import { Response } from "express";
import { TenantRequest } from "../common/tenant-context";
import { HiringService } from "./hiring.service";
import { IngestionService } from "../common/ingestion.service";
import { DiagnosticsService } from "../common/diagnostics.service";
import { okEnvelope, errEnvelope } from "../common/analytics-envelope";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";
import { v4 as uuidv4 } from "uuid";

class ApplicantDto {
  @IsString()
  source!: string;

  @IsString()
  externalId!: string;

  @IsString()
  fullName!: string;

  @IsString()
  email!: string;

  @IsString()
  stage!: "applied" | "screening" | "interview" | "offer" | "hired" | "rejected";

  @IsOptional()
  @IsString()
  appliedAt?: string;
}

class IngestHiringDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ApplicantDto)
  applicants!: ApplicantDto[];
}

@Controller("hiring")
@UseGuards(JwtAuthGuard, RolesGuard)
export class HiringController {
  private readonly logger = new Logger(HiringController.name);

  constructor(
    private readonly hiring: HiringService,
    private readonly ingestion: IngestionService,
    private readonly diagnostics: DiagnosticsService,
  ) {}

  @Get("diagnostics")
  @Roles("owner", "admin", "member")
  diagnose(@Req() req: TenantRequest) {
    return this.diagnostics.buildReport(req.tenantId, "hiring");
  }

  @Post("sync")
  @Roles("owner", "admin")
  sync(@Req() req: TenantRequest, @Body() dto: IngestHiringDto) {
    return this.hiring.ingestFromGoogleSheet(req.tenantId, dto.applicants);
  }

  @Post("sync/google-sheets")
  @Roles("owner", "admin")
  syncGoogleSheets(@Req() req: TenantRequest) {
    return this.hiring.pullFromGoogleSheets(req.tenantId);
  }

  @Get("funnel")
  @Roles("owner", "admin", "member")
  funnel(@Req() req: TenantRequest) {
    return this.hiring.funnel(req.tenantId);
  }

  @Get("top")
  @Roles("owner", "admin", "member")
  top(@Req() req: TenantRequest) {
    return this.hiring.topApplicants(req.tenantId);
  }

  @Get("analytics")
  @Roles("owner", "admin", "member")
  @Header("Cache-Control", "private, max-age=60, stale-while-revalidate=300")
  async analytics(
    @Req() req: TenantRequest,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("stage") stage?: string,
    @Query("source") source?: string,
  ) {
    const reqId = uuidv4();
    try {
      this.logger.log(`[${reqId}] GET hiring analytics for ${req.tenantId}`);
      return okEnvelope("hiring-analytics", await this.hiring.analytics(req.tenantId, { dateFrom, dateTo, stage, source }));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Failed to fetch hiring analytics";
      this.logger.error(`[${reqId}] Failed Hiring Analytics | ${msg}`, e instanceof Error ? e.stack : undefined);
      return errEnvelope("hiring-analytics", "DATA_UNAVAILABLE", msg, reqId);
    }
  }

  @Get("jobs")
  @Roles("owner", "admin")
  jobs(@Req() req: TenantRequest) {
    return this.ingestion.getJobs(req.tenantId, "hiring");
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
    const result = await this.hiring.exportData(req.tenantId, format);
    const ext = format === "csv" ? "csv" : "json";
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="hiring-export.${ext}"`);
    res.send(result.data);
  }
}
