import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { SalesSyncService } from "./sales-sync.service";
import { SalesMetricsService } from "./sales-metrics.service";
import { SalesForecastService } from "./sales-forecast.service";
import { syncHiringApplicantsFromConfiguredCsvLink } from "./hiring-csv-link";
import { HiringSyncIssue, syncHiringApplicantsFromConfiguredGoogleSheet } from "./hiring-google-sheets";
import { normalizeSalesCurrencyCode } from "./sales-currency";

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly activeSalesRefresh = new Map<string, Promise<any>>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly activeHiringRefresh = new Map<string, Promise<any>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly salesSync: SalesSyncService,
    private readonly salesMetrics: SalesMetricsService,
    private readonly salesForecast: SalesForecastService,
  ) {}

  /**
   * Refresh sales aggregate table from raw data.
   * Uses optimized batching for high performance during onboarding.
   */
  async refreshSalesAggregates(tenantId: string) {
    if (this.activeSalesRefresh.has(tenantId)) {
      this.logger.debug(`Sales refresh already in progress for tenant ${tenantId}, waiting for it to finish...`);
      return this.activeSalesRefresh.get(tenantId)!;
    }

    const refreshPromise = this._doRefreshSalesAggregates(tenantId).finally(() => {
      this.activeSalesRefresh.delete(tenantId);
    });

    this.activeSalesRefresh.set(tenantId, refreshPromise);
    return refreshPromise;
  }

  private async _doRefreshSalesAggregates(tenantId: string) {
    const sync = await this.salesSync.refreshConfiguredSalesSourceWithDiagnostics(tenantId);
    const recordSync = await this.salesSync.refreshConfiguredSalesRecordsWithDiagnostics(tenantId);

    // 1. Legacy Leads Aggregates
    const leads = await this.prisma.salesLead.findMany({
      where: { tenantId },
      select: { status: true, source: true, valueEstimate: true, createdAt: true },
    });

    const buckets = this.salesMetrics.buildAggregateBuckets(leads);
    const refreshedAt = new Date();

    await this.prisma.salesAggregate.deleteMany({ where: { tenantId } });
    if (buckets.length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (this.prisma.salesAggregate as any).createMany({
        data: buckets.map((b) => ({
          tenantId,
          period: b.period,
          status: b.status,
          source: b.source,
          leadCount: b.leadCount,
          totalValue: b.totalValue,
          avgValue: b.avgValue,
          refreshedAt,
        })),
      });
    }

    // 2. Transactional Records Aggregates
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let records: any[] = [];
    try {
      records = await this.prisma.salesRecord.findMany({
        where: { tenantId },
        include: { categories: true },
      });
    } catch {
      this.logger.warn(`SalesRecord table not yet available for tenant ${tenantId} — skipping record aggregate refresh`);
    }

    const recordBuckets = this.salesMetrics.buildRecordAggregateBuckets(records);
    try {
      await this.prisma.salesRecordAggregate.deleteMany({ where: { tenantId } });
    } catch {
      this.logger.warn(`SalesRecordAggregate table not yet available for tenant ${tenantId} — skipping aggregate cleanup`);
    }
    if (recordBuckets.length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (this.prisma.salesRecordAggregate as any).createMany({
        data: recordBuckets.map((rb) => ({
          tenantId,
          period: rb.period,
          categoryName: rb.categoryName,
          totalValue: rb.totalValue,
          recordCount: rb.recordCount,
          refreshedAt,
        })),
      });
    }

    this.logger.log(`Refreshed sales aggregates for tenant ${tenantId}: ${buckets.length} lead buckets, ${recordBuckets.length} record buckets.`);
    return { refreshed: recordBuckets.length, sync, recordSync, currencyCode: recordSync.currencyCode };
  }

  /**
   * Refresh hiring aggregate table from raw data.
   */
  async refreshHiringAggregates(tenantId: string) {
    if (this.activeHiringRefresh.has(tenantId)) {
      this.logger.debug(`Hiring refresh already in progress for tenant ${tenantId}, waiting for it to finish...`);
      return this.activeHiringRefresh.get(tenantId)!;
    }

    const refreshPromise = this._doRefreshHiringAggregates(tenantId).finally(() => {
      this.activeHiringRefresh.delete(tenantId);
    });

    this.activeHiringRefresh.set(tenantId, refreshPromise);
    return refreshPromise;
  }

  private async _doRefreshHiringAggregates(tenantId: string) {
    let importedFromGoogleSheets = 0;
    let importedFromCsvLink = 0;
    let sync:
      | {
          ok: true;
          sourceKey: "google-sheets" | "csv-link";
          imported: number;
        }
      | {
          ok: false;
          sourceKey: "google-sheets";
          imported: number;
          errorCode: string;
          message: string;
        } = {
      ok: true,
      sourceKey: "google-sheets",
      imported: 0,
    };

    try {
      importedFromGoogleSheets = await syncHiringApplicantsFromConfiguredGoogleSheet(this.prisma, tenantId);
      if (importedFromGoogleSheets > 0) {
        sync = {
          ok: true,
          sourceKey: "google-sheets",
          imported: importedFromGoogleSheets,
        };
      } else {
        importedFromCsvLink = await syncHiringApplicantsFromConfiguredCsvLink(this.prisma, tenantId);
        sync = {
          ok: true,
          sourceKey: importedFromCsvLink > 0 ? "csv-link" : "google-sheets",
          imported: importedFromGoogleSheets + importedFromCsvLink,
        };
      }
    } catch (error) {
      const errorCode = error instanceof HiringSyncIssue ? error.code : "HIRING_SYNC_UNKNOWN";
      const message = error instanceof Error ? error.message : "Hiring data sync failed due to an unexpected error.";
      this.logger.warn(`Hiring sync error for tenant ${tenantId} [${errorCode}]: ${message}`);
      sync = {
        ok: false,
        sourceKey: "google-sheets",
        imported: 0,
        errorCode,
        message,
      };
    }

    let applicants: Array<{ stage: string; source: string; appliedAt: Date | null; createdAt: Date }> = [];
    try {
      applicants = await this.prisma.applicant.findMany({
        where: { tenantId },
        select: { stage: true, source: true, appliedAt: true, createdAt: true },
      });
    } catch {
      // appliedAt column may not exist yet — fall back without it
      try {
        const rows = await this.prisma.applicant.findMany({
          where: { tenantId },
          select: { stage: true, source: true, createdAt: true },
        });
        applicants = rows.map((r) => ({ ...r, appliedAt: null }));
      } catch (fallbackErr) {
        this.logger.warn(`Applicant table unavailable for tenant ${tenantId}: ${fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)}`);
      }
    }

    const buckets = new Map<string, number>();

    for (const a of applicants) {
      const effectiveDate = a.appliedAt ?? a.createdAt;
      const period = effectiveDate.toISOString().slice(0, 7);
      const key = `${period}|${a.stage}|${a.source}`;
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
    }

    const refreshedAt = new Date();
    await this.prisma.hiringAggregate.deleteMany({ where: { tenantId } });

    if (buckets.size > 0) {
      const data = Array.from(buckets.entries()).map(([key, count]) => {
        const [period, stage, source] = key.split("|");
        return {
          tenantId,
          period,
          stage,
          source,
          applicantCount: count,
          refreshedAt,
        };
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (this.prisma.hiringAggregate as any).createMany({ data });
    }

    this.logger.log(`Refreshed ${buckets.size} hiring aggregate buckets for tenant ${tenantId}`);
    return {
      refreshed: buckets.size,
      imported: importedFromGoogleSheets + importedFromCsvLink,
      sourceKey: sync.sourceKey,
      sync,
    };
  }

  async getSalesTrend(tenantId: string) {
    try { await this.salesSync.refreshConfiguredSalesSource(tenantId); } catch { /* sync errors are non-fatal for reads */ }

    const leads = await this.prisma.salesLead.findMany({
      where: { tenantId },
      select: { valueEstimate: true, status: true, source: true, createdAt: true },
    });

    if (leads.length > 0) {
      return this.salesMetrics.buildTrend(leads as Array<{ valueEstimate: number; status: string; source: string; createdAt: Date }>);
    }

    try {
      await this.salesSync.refreshConfiguredSalesRecords(tenantId);
    } catch {
      // Continue with whatever transaction data is already stored locally.
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let txRecords: any[] = [];
    try {
      txRecords = await this.prisma.salesRecord.findMany({
        where: { tenantId },
        include: { categories: true },
      });
    } catch {
      // SalesRecord table not yet migrated — return empty trend
    }

    if (txRecords.length > 0) {
      return this.salesMetrics.buildRecordTrend(txRecords);
    }

    return {
      totalLeads: 0,
      pipelineValue: 0,
      wonValue: 0,
      trendPercentage: 0,
      trendDirection: "flat" as const,
      lastMonthValue: 0,
    };
  }

  async getSalesForecast(tenantId: string) {
    try {
      return await this.salesForecast.buildForecast(tenantId);
    } catch {
      return { forecastRevenue: 0, weightedPipelineValue: 0, confidenceScore: 0, trendPercentage: 0, trendDirection: "flat" as const, winningSignals: [] };
    }
  }

  async getSalesCurrency(tenantId: string): Promise<string | null> {
    const session = await this.prisma.onboardingSession.findUnique({
      where: { tenantId },
      select: { answers: true },
    });

    const answers =
      session?.answers && typeof session.answers === "object" && !Array.isArray(session.answers)
        ? (session.answers as Record<string, unknown>)
        : null;

    const salesStep =
      answers?.["sales-required"] && typeof answers["sales-required"] === "object" && !Array.isArray(answers["sales-required"])
        ? (answers["sales-required"] as Record<string, unknown>)
        : null;

    const onboardingCurrency = normalizeSalesCurrencyCode(salesStep?.currency);
    if (onboardingCurrency) return onboardingCurrency;

    try {
      const latestRecord = await this.prisma.salesRecord.findFirst({
        where: { tenantId },
        orderBy: { updatedAt: "desc" },
        select: { metadata: true },
      });

      if (
        latestRecord?.metadata &&
        typeof latestRecord.metadata === "object" &&
        !Array.isArray(latestRecord.metadata)
      ) {
        return normalizeSalesCurrencyCode((latestRecord.metadata as Record<string, unknown>).currencyCode);
      }
    } catch {
      // SalesRecord table not yet migrated — currency falls back to null
    }

    return null;
  }

  /**
   * Fast analytics query from pre-computed aggregates.
   */
  async getSalesAggregates(tenantId: string, filters?: { periodFrom?: string; periodTo?: string; status?: string; source?: string }) {
    const where: Record<string, unknown> = { tenantId };
    if (filters?.status) where.status = filters.status;
    if (filters?.source) where.source = filters.source;
    if (filters?.periodFrom || filters?.periodTo) {
      where.period = {};
      if (filters.periodFrom) (where.period as Record<string, unknown>).gte = filters.periodFrom;
      if (filters.periodTo) (where.period as Record<string, unknown>).lte = filters.periodTo;
    }

    return this.prisma.salesAggregate.findMany({
      where: where as Prisma.SalesAggregateWhereInput,
      orderBy: { period: "asc" },
    });
  }

  async getHiringAggregates(tenantId: string, filters?: { periodFrom?: string; periodTo?: string; stage?: string; source?: string }) {
    const where: Record<string, unknown> = { tenantId };
    if (filters?.stage) where.stage = filters.stage;
    if (filters?.source) where.source = filters.source;
    if (filters?.periodFrom || filters?.periodTo) {
      where.period = {};
      if (filters.periodFrom) (where.period as Record<string, unknown>).gte = filters.periodFrom;
      if (filters.periodTo) (where.period as Record<string, unknown>).lte = filters.periodTo;
    }

    return this.prisma.hiringAggregate.findMany({
      where: where as Prisma.HiringAggregateWhereInput,
      orderBy: { period: "asc" },
    });
  }
}
