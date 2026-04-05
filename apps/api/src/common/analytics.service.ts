import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  getConfiguredSalesGoogleSheetsLink,
  loadSalesLeadsFromGoogleSheet,
  persistSalesLeads,
} from "./sales-google-sheets";

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Refresh sales aggregate table from raw data.
   * Acts as a materialized view — call on ingestion completion or on a schedule.
   */
  async refreshSalesAggregates(tenantId: string) {
    const leads = await this.prisma.salesLead.findMany({
      where: { tenantId },
      select: { status: true, source: true, valueEstimate: true, createdAt: true },
    });

    const buckets = new Map<string, { count: number; totalValue: number }>();

    for (const lead of leads) {
      const period = lead.createdAt.toISOString().slice(0, 7);
      const key = `${period}|${lead.status}|${lead.source}`;
      const bucket = buckets.get(key) ?? { count: 0, totalValue: 0 };
      bucket.count++;
      bucket.totalValue += lead.valueEstimate;
      buckets.set(key, bucket);
    }

    // Delete old aggregates for this tenant and upsert fresh ones
    await this.prisma.salesAggregate.deleteMany({ where: { tenantId } });

    for (const [key, data] of buckets) {
      const [period, status, source] = key.split("|");
      await this.prisma.salesAggregate.create({
        data: {
          tenantId,
          period,
          status,
          source,
          leadCount: data.count,
          totalValue: data.totalValue,
          avgValue: data.count > 0 ? data.totalValue / data.count : 0,
          refreshedAt: new Date(),
        },
      });
    }

    this.logger.log(`Refreshed ${buckets.size} sales aggregate buckets for tenant ${tenantId}`);
    return { refreshed: buckets.size };
  }

  /**
   * Refresh hiring aggregate table from raw data.
   */
  async refreshHiringAggregates(tenantId: string) {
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
    return { refreshed: buckets.size };
  }

  async getSalesTrend(tenantId: string) {
    await this.syncSalesGoogleSheetIfConfigured(tenantId);

    const leads = await this.prisma.salesLead.findMany({
      where: { tenantId },
      select: { valueEstimate: true, status: true, createdAt: true },
    });

    const monthlyTotals = new Map<string, number>();
    for (const lead of leads) {
      const period = lead.createdAt.toISOString().slice(0, 7);
      monthlyTotals.set(period, (monthlyTotals.get(period) ?? 0) + lead.valueEstimate);
    }

    const periods = [...monthlyTotals.keys()].sort();
    const pipelineValue = leads.reduce((sum, lead) => sum + lead.valueEstimate, 0);
    const wonValue = leads.filter((lead) => lead.status === "won").reduce((sum, lead) => sum + lead.valueEstimate, 0);
    const lastMonthValue = periods.length > 0 ? monthlyTotals.get(periods[periods.length - 1]) ?? 0 : 0;
    const previousMonthValue = periods.length > 1 ? monthlyTotals.get(periods[periods.length - 2]) ?? 0 : 0;
    const trendPercentage = previousMonthValue > 0 ? ((lastMonthValue - previousMonthValue) / previousMonthValue) * 100 : 0;

    return {
      pipelineValue,
      wonValue,
      trendPercentage,
      trendDirection: trendPercentage > 0 ? "up" : trendPercentage < 0 ? "down" : "flat",
      lastMonthValue,
    };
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

  private async syncSalesGoogleSheetIfConfigured(tenantId: string) {
    const link = await getConfiguredSalesGoogleSheetsLink(this.prisma, tenantId);
    if (!link) {
      return;
    }

    const leads = await loadSalesLeadsFromGoogleSheet(link);
    if (leads.length === 0) {
      return;
    }

    await persistSalesLeads(this.prisma, tenantId, leads);
  }
}
