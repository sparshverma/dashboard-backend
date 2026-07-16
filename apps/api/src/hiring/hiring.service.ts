import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { IngestionService, IngestionResult } from "../common/ingestion.service";
import { getConfiguredHiringGoogleSheets, HiringSyncIssue, loadHiringApplicantsFromGoogleSheet } from "../common/hiring-google-sheets";
import { parseHiringAppliedAt } from "../common/hiring-csv-link";
import { AnalyticsCacheService } from "../common/analytics-cache.service";
import { recycleThroughPipeline } from "../common/pipeline-recycle.helper";

type IngestApplicantInput = {
  source: string;
  externalId: string;
  fullName: string;
  email: string;
  stage: "applied" | "screening" | "interview" | "offer" | "hired" | "rejected";
  appliedAt?: Date | string | null;
};

type HiringSyncResult = IngestionResult | { imported: number; source: string; message?: string; errorCode?: string };

@Injectable()
export class HiringService {
  private readonly logger = new Logger(HiringService.name);
  private readonly activeHiringSyncs = new Map<string, Promise<HiringSyncResult>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly ingestion: IngestionService,
    private readonly cache: AnalyticsCacheService,
  ) {}

  async pullFromGoogleSheets(tenantId: string): Promise<HiringSyncResult> {
    if (this.activeHiringSyncs.has(tenantId)) {
      this.logger.debug(`Hiring sync already in progress for tenant ${tenantId}, waiting for it to finish...`);
      return this.activeHiringSyncs.get(tenantId)!;
    }

    const syncPromise = this._doPullFromGoogleSheets(tenantId).finally(() => {
      this.activeHiringSyncs.delete(tenantId);
    });

    this.activeHiringSyncs.set(tenantId, syncPromise);
    return syncPromise;
  }

  private async _doPullFromGoogleSheets(tenantId: string): Promise<HiringSyncResult> {
    const configuredSheet = await getConfiguredHiringGoogleSheets(this.prisma, tenantId);
    if (!configuredSheet) {
      const msg = "No tenant-specific hiring Google Sheets link is configured";
      await this.ingestion.logSyncError(tenantId, "hiring", "SYNC_NO_CONFIG", msg);
      return { imported: 0, source: "google-sheets", message: msg, errorCode: "SYNC_NO_CONFIG" };
    }

    try {
      const applicants = await loadHiringApplicantsFromGoogleSheet(configuredSheet.googleSheetsLink, {
        source: configuredSheet.source,
        stage: configuredSheet.stage,
      });

      return this.ingestFromGoogleSheet(tenantId, applicants);
    } catch (error) {
      if (error instanceof HiringSyncIssue) {
        await this.ingestion.logSyncError(tenantId, "hiring", error.code, error.message);
        return {
          imported: 0,
          source: "google-sheets",
          errorCode: error.code,
          message: error.message,
        };
      }

      await this.ingestion.logSyncError(tenantId, "hiring", "SYNC_UNKNOWN_ERROR", error instanceof Error ? error.message : "Unknown error");
      throw error;
    }
  }

  async ingestFromGoogleSheet(tenantId: string, applicants: IngestApplicantInput[]): Promise<IngestionResult> {
    return this.ingestion.submit(
      tenantId,
      "hiring",
      applicants.map((a) => ({ ...a })),
      async (tid, item) => {
        const applicant = item as unknown as IngestApplicantInput;
        const appliedAt = normalizeAppliedAt(applicant.appliedAt);
        await this.prisma.applicant.upsert({
          where: { tenantId_externalId: { tenantId: tid, externalId: applicant.externalId } },
          create: { tenantId: tid, ...applicant, appliedAt },
          update: { ...applicant, appliedAt },
        });
      },
      async (tid, item) => {
        const applicant = item as unknown as IngestApplicantInput;
        await recycleThroughPipeline(tid, applicant.source || "hiring-sheets", applicant);
      },
    );
  }

  async funnel(tenantId: string) {
    await this._syncIgnoreErrors(tenantId);
    const applicants = (await this.prisma.applicant.findMany({ where: { tenantId } })) as Array<{ stage: string }>;
    const stageCounts = applicants.reduce((acc: Record<string, number>, item: { stage: string }) => {
      acc[item.stage] = (acc[item.stage] ?? 0) + 1;
      return acc;
    }, {});
    return { totalApplicants: applicants.length, stageCounts };
  }

  async topApplicants(tenantId: string) {
    await this._syncIgnoreErrors(tenantId);
    try {
      return await this.prisma.applicant.findMany({
        where: { tenantId },
        orderBy: [{ score: "desc" }, { appliedAt: "desc" }, { createdAt: "desc" }],
        take: 5,
      });
    } catch {
      // appliedAt column may not exist yet — fall back to ordering without it
      return this.prisma.applicant.findMany({
        where: { tenantId },
        orderBy: [{ score: "desc" }, { createdAt: "desc" }],
        take: 5,
      });
    }
  }

  private async _syncIgnoreErrors(tenantId: string): Promise<void> {
    try {
      await this.pullFromGoogleSheets(tenantId);
    } catch (err) {
      this.logger.warn(
        `Auto-sync before read failed for tenant ${tenantId} (non-fatal): ` +
        `${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async analytics(tenantId: string, filters: { dateFrom?: string; dateTo?: string; stage?: string; source?: string }) {
    const cacheKey = this.cache.buildKey(tenantId, "hiring", "analytics", filters.dateFrom, filters.dateTo, filters.stage, filters.source);
    const cached = this.cache.get<unknown>(cacheKey);
    if (cached !== undefined) return cached;

    const where: Prisma.ApplicantWhereInput = { tenantId };

    if (filters.dateFrom || filters.dateTo) {
      const effectiveDateFilter: Prisma.DateTimeFilter = {};
      if (filters.dateFrom) effectiveDateFilter.gte = new Date(filters.dateFrom);
      if (filters.dateTo) effectiveDateFilter.lte = new Date(filters.dateTo);
      where.OR = [
        { appliedAt: effectiveDateFilter },
        { appliedAt: null, createdAt: effectiveDateFilter },
      ];
    }
    if (filters.stage) where.stage = filters.stage;
    if (filters.source) where.source = filters.source;

    let applicants: Array<{ stage: string; source: string; appliedAt: Date | null; createdAt: Date }>;
    try {  // appliedAt guard
      applicants = await this.prisma.applicant.findMany({ where }) as Array<{
        stage: string; source: string; appliedAt: Date | null; createdAt: Date;
      }>;
    } catch {
      // appliedAt column may not exist yet — retry without date filter referencing that column
      const safeWhere: Prisma.ApplicantWhereInput = { tenantId };
      if (filters.stage) safeWhere.stage = filters.stage;
      if (filters.source) safeWhere.source = filters.source;
      if (filters.dateFrom || filters.dateTo) {
        const createdFilter: Prisma.DateTimeFilter = {};
        if (filters.dateFrom) createdFilter.gte = new Date(filters.dateFrom);
        if (filters.dateTo) createdFilter.lte = new Date(filters.dateTo);
        safeWhere.createdAt = createdFilter;
      }
      const rows = await this.prisma.applicant.findMany({ where: safeWhere }) as Array<{
        stage: string; source: string; createdAt: Date;
      }>;
      applicants = rows.map((r) => ({ ...r, appliedAt: null }));
    }

    const total = applicants.length;

    // Stage funnel breakdown
    const byStage: Record<string, number> = {};
    for (const a of applicants) {
      byStage[a.stage] = (byStage[a.stage] ?? 0) + 1;
    }

    // Source breakdown
    const bySource: Record<string, number> = {};
    for (const a of applicants) {
      bySource[a.source] = (bySource[a.source] ?? 0) + 1;
    }

    // Time series
    const byMonth: Record<string, number> = {};
    for (const a of applicants) {
      const effectiveDate = a.appliedAt ?? a.createdAt;
      const month = effectiveDate.toISOString().slice(0, 7);
      byMonth[month] = (byMonth[month] ?? 0) + 1;
    }

    const hired = byStage["hired"] ?? 0;

    const result = {
      totalApplicants: total,
      hireRate: total > 0 ? hired / total : 0,
      byStage,
      bySource,
      byMonth: Object.entries(byMonth).sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => ({ month, count })),
    };
    this.cache.set(cacheKey, result);
    return result;
  }

  async exportData(tenantId: string, format: "csv" | "json"): Promise<{ contentType: string; data: string }> {
    await this._syncIgnoreErrors(tenantId);
    const applicants = await this.prisma.applicant.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
    });

    if (format === "csv") {
      const header = "id,source,externalId,fullName,email,stage,score,appliedAt,createdAt";
      const rows = applicants.map((a) =>
        [
          a.id,
          a.source,
          a.externalId,
          `"${a.fullName}"`,
          a.email,
          a.stage,
          a.score ?? "",
          a.appliedAt?.toISOString() ?? "",
          a.createdAt.toISOString(),
        ].join(","),
      );
      return { contentType: "text/csv", data: [header, ...rows].join("\n") };
    }

    return { contentType: "application/json", data: JSON.stringify(applicants, null, 2) };
  }
}

function normalizeAppliedAt(value: Date | string | null | undefined): Date | null {
  if (!value) {
    return null;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  return parseHiringAppliedAt(value);
}
