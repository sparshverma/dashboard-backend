import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { SalesSyncService } from "./sales-sync.service";
import { SalesMetricsService } from "./sales-metrics.service";
import { SalesForecastService } from "./sales-forecast.service";
import { syncHiringApplicantsFromConfiguredCsvLink } from "./hiring-csv-link";
import { syncHiringApplicantsFromConfiguredGoogleSheet } from "./hiring-google-sheets";

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly salesSync: SalesSyncService,
    private readonly salesMetrics: SalesMetricsService,
    private readonly salesForecast: SalesForecastService,
  ) {}

  /**
   * Refresh sales aggregate table from raw data.
   * Acts as a materialized view — call on ingestion completion or on a schedule.
   */
  async refreshSalesAggregates(tenantId: string) {
    const sync = await this.salesSync.refreshConfiguredSalesSourceWithDiagnostics(tenantId);

    const leads = await this.prisma.salesLead.findMany({
      where: { tenantId },
      select: { status: true, source: true, valueEstimate: true, createdAt: true },
    });

    const buckets = this.salesMetrics.buildAggregateBuckets(leads);

    // Delete old aggregates for this tenant and upsert fresh ones
    await this.prisma.salesAggregate.deleteMany({ where: { tenantId } });

    for (const bucket of buckets) {
      await this.prisma.salesAggregate.create({
        data: {
          tenantId,
          period: bucket.period,
          status: bucket.status,
          source: bucket.source,
          leadCount: bucket.leadCount,
          totalValue: bucket.totalValue,
          avgValue: bucket.avgValue,
          refreshedAt: new Date(),
        },
      });
    }

    this.logger.log(`Refreshed ${buckets.length} sales aggregate buckets for tenant ${tenantId}`);
    return { refreshed: buckets.length, sync };
  }

  /**
   * Refresh hiring aggregate table from raw data.
   */
  async refreshHiringAggregates(tenantId: string) {
    const importedFromGoogleSheets = await syncHiringApplicantsFromConfiguredGoogleSheet(this.prisma, tenantId);
    const importedFromCsvLink = importedFromGoogleSheets > 0
      ? 0
      : await syncHiringApplicantsFromConfiguredCsvLink(this.prisma, tenantId);

    const applicants = await this.prisma.applicant.findMany({
      where: { tenantId },
      select: { stage: true, source: true, createdAt: true },
    });

    const buckets = new Map<string, number>();

    for (const a of applicants) {
      const period = a.createdAt.toISOString().slice(0, 7);
      const key = `${period}|${a.stage}|${a.source}`;
      buckets.set(key, (buckets.get(key) ?? 0) + 1);
    }

    await this.prisma.hiringAggregate.deleteMany({ where: { tenantId } });

    for (const [key, count] of buckets) {
      const [period, stage, source] = key.split("|");
      await this.prisma.hiringAggregate.create({
        data: {
          tenantId,
          period,
          stage,
          source,
          applicantCount: count,
          refreshedAt: new Date(),
        },
      });
    }

    this.logger.log(`Refreshed ${buckets.size} hiring aggregate buckets for tenant ${tenantId}`);
    return {
      refreshed: buckets.size,
      imported: importedFromGoogleSheets + importedFromCsvLink,
      sourceKey: importedFromGoogleSheets > 0 ? "google-sheets" : importedFromCsvLink > 0 ? "csv-link" : null,
    };
  }

  async getSalesTrend(tenantId: string) {
    await this.salesSync.refreshConfiguredSalesSource(tenantId);

    const leads = await this.prisma.salesLead.findMany({
      where: { tenantId },
      select: { valueEstimate: true, status: true, createdAt: true },
    });

    const trend = this.salesMetrics.buildTrend(leads as Array<{ valueEstimate: number; status: string; source: string; createdAt: Date }>);

    return {
      pipelineValue: trend.pipelineValue,
      wonValue: trend.wonValue,
      trendPercentage: trend.trendPercentage,
      trendDirection: trend.trendDirection,
      lastMonthValue: trend.lastMonthValue,
    };
  }

  async getSalesForecast(tenantId: string) {
    return this.salesForecast.buildForecast(tenantId);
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
