import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { ToolFilters, ToolName } from "./assistant.types";
import { AiService } from "../ai/ai.service";


@Injectable()
export class AssistantToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
  ) {}

  async execute(tenantId: string, toolName: ToolName, args: ToolFilters): Promise<unknown> {
    const maxRows = parseInt(process.env.ASSISTANT_MAX_TOOL_ROWS ?? "200", 10);

    switch (toolName) {
      case "query_sales_summary":
        return this.querySalesSummary(tenantId, args);
      case "query_sales_by_product":
        return this.querySalesByProduct(tenantId, args, maxRows);
      case "query_sales_by_channel":
        return this.querySalesByChannel(tenantId, args, maxRows);
      case "query_daily_sales":
        return this.queryDailySales(tenantId, args, maxRows);
      case "query_monthly_sales":
        return this.queryMonthlySales(tenantId, args, maxRows);
      case "query_hiring_summary":
        return this.queryHiringSummary(tenantId, args);
      case "query_applicants":
        return this.queryApplicants(tenantId, args, maxRows);
      case "search_knowledge_base":
        return this.searchKnowledgeBase(tenantId, args);
      case "query_integration_status":
        return this.queryIntegrationStatus(tenantId);
      default:
        return { error: `Unknown tool: ${String(toolName)}` };
    }
  }

  private buildRecordWhere(
    tenantId: string,
    filters: Pick<ToolFilters, "dateFrom" | "dateTo" | "product" | "channel">,
  ): Prisma.SalesRecordWhereInput {
    const where: Prisma.SalesRecordWhereInput = { tenantId };
    if (filters.dateFrom || filters.dateTo) {
      where.recordDate = {};
      if (filters.dateFrom) (where.recordDate as Prisma.DateTimeFilter).gte = new Date(filters.dateFrom);
      if (filters.dateTo) (where.recordDate as Prisma.DateTimeFilter).lte = new Date(filters.dateTo);
    }
    if (filters.product) where.product = filters.product;
    if (filters.channel) where.channel = filters.channel;
    return where;
  }

  async querySalesSummary(tenantId: string, filters: ToolFilters) {
    const where = this.buildRecordWhere(tenantId, filters);
    const records = await this.prisma.salesRecord.findMany({ where });

    const totalRevenue = records.reduce((s, r) => s + r.totalValue, 0);
    const unitsSold = records.reduce((s, r) => s + (r.covers ?? 0), 0);
    const recordCount = records.length;

    const productTotals = new Map<string, number>();
    const channelTotals = new Map<string, number>();
    for (const r of records) {
      if (r.product) productTotals.set(r.product, (productTotals.get(r.product) ?? 0) + r.totalValue);
      if (r.channel) channelTotals.set(r.channel, (channelTotals.get(r.channel) ?? 0) + r.totalValue);
    }
    const topProduct = [...productTotals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const topChannel = [...channelTotals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    return {
      totalRevenue: Math.round(totalRevenue * 100) / 100,
      unitsSold: Math.round(unitsSold),
      recordCount,
      topProduct,
      topChannel,
      appliedFilters: filters,
    };
  }

  async querySalesByProduct(tenantId: string, filters: ToolFilters, maxRows: number) {
    const where = this.buildRecordWhere(tenantId, { ...filters, product: undefined });
    where.product = { not: null };

    const records = await this.prisma.salesRecord.findMany({ where });
    const totals = new Map<string, { revenue: number; units: number; records: number }>();
    for (const r of records) {
      const key = r.product!;
      const e = totals.get(key) ?? { revenue: 0, units: 0, records: 0 };
      e.revenue += r.totalValue;
      e.units += r.covers ?? 0;
      e.records++;
      totals.set(key, e);
    }

    return [...totals.entries()]
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, maxRows)
      .map(([product, d]) => ({
        product,
        totalRevenue: Math.round(d.revenue * 100) / 100,
        unitsSold: Math.round(d.units),
        recordCount: d.records,
        avgRevenuePerUnit: d.units > 0 ? Math.round((d.revenue / d.units) * 100) / 100 : null,
      }));
  }

  async querySalesByChannel(tenantId: string, filters: ToolFilters, maxRows: number) {
    const where = this.buildRecordWhere(tenantId, { ...filters, channel: undefined });
    where.channel = { not: null };

    const records = await this.prisma.salesRecord.findMany({ where });
    const totals = new Map<string, { revenue: number; units: number; records: number }>();
    for (const r of records) {
      const key = r.channel!;
      const e = totals.get(key) ?? { revenue: 0, units: 0, records: 0 };
      e.revenue += r.totalValue;
      e.units += r.covers ?? 0;
      e.records++;
      totals.set(key, e);
    }

    return [...totals.entries()]
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, maxRows)
      .map(([channel, d]) => ({
        channel,
        totalRevenue: Math.round(d.revenue * 100) / 100,
        unitsSold: Math.round(d.units),
        recordCount: d.records,
        avgRevenuePerUnit: d.units > 0 ? Math.round((d.revenue / d.units) * 100) / 100 : null,
      }));
  }

  async queryDailySales(tenantId: string, filters: ToolFilters, maxRows: number) {
    const where = this.buildRecordWhere(tenantId, filters);
    const records = await this.prisma.salesRecord.findMany({
      where,
      orderBy: { recordDate: "asc" },
      take: maxRows,
    });

    const buckets = new Map<string, { revenue: number; units: number }>();
    for (const r of records) {
      const date = r.recordDate.toISOString().slice(0, 10);
      const e = buckets.get(date) ?? { revenue: 0, units: 0 };
      e.revenue += r.totalValue;
      e.units += r.covers ?? 0;
      buckets.set(date, e);
    }

    return [...buckets.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, d]) => ({
        date,
        totalRevenue: Math.round(d.revenue * 100) / 100,
        unitsSold: Math.round(d.units),
      }));
  }

  async queryMonthlySales(tenantId: string, filters: ToolFilters, maxRows: number) {
    const where = this.buildRecordWhere(tenantId, filters);
    const records = await this.prisma.salesRecord.findMany({
      where,
      include: { categories: true },
      orderBy: { recordDate: "asc" },
    });

    const buckets = new Map<string, { revenue: number; units: number; categories: Record<string, number> }>();
    for (const r of records) {
      const month = r.recordDate.toISOString().slice(0, 7);
      const e = buckets.get(month) ?? { revenue: 0, units: 0, categories: {} };
      e.revenue += r.totalValue;
      e.units += r.covers ?? 0;
      for (const cat of r.categories) {
        e.categories[cat.categoryName] = (e.categories[cat.categoryName] ?? 0) + cat.value;
      }
      buckets.set(month, e);
    }

    return [...buckets.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, maxRows)
      .map(([month, d]) => ({
        month,
        totalRevenue: Math.round(d.revenue * 100) / 100,
        unitsSold: Math.round(d.units),
        categories: d.categories,
      }));
  }

  async queryHiringSummary(tenantId: string, filters: ToolFilters) {
    const where: Prisma.ApplicantWhereInput = { tenantId };
    if (filters.dateFrom || filters.dateTo) {
      where.appliedAt = {};
      if (filters.dateFrom) (where.appliedAt as Prisma.DateTimeNullableFilter).gte = new Date(filters.dateFrom);
      if (filters.dateTo) (where.appliedAt as Prisma.DateTimeNullableFilter).lte = new Date(filters.dateTo);
    }

    const applicants = await this.prisma.applicant.findMany({ where });
    const totalApplicants = applicants.length;
    const byStage: Record<string, number> = {};
    let hired = 0;
    for (const a of applicants) {
      byStage[a.stage] = (byStage[a.stage] ?? 0) + 1;
      if (a.stage.toLowerCase() === "hired") hired++;
    }
    const hireRate = totalApplicants > 0 ? Math.round((hired / totalApplicants) * 1000) / 10 : 0;

    const sources = new Map<string, number>();
    for (const a of applicants) sources.set(a.source, (sources.get(a.source) ?? 0) + 1);
    const topSource = [...sources.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    return { totalApplicants, hired, hireRate, byStage, topSource };
  }

  async queryApplicants(tenantId: string, filters: ToolFilters, maxRows: number) {
    const where: Prisma.ApplicantWhereInput = { tenantId };
    if (filters.stage) where.stage = filters.stage;
    if (filters.source) where.source = { contains: filters.source, mode: "insensitive" };
    if (filters.dateFrom || filters.dateTo) {
      where.appliedAt = {};
      if (filters.dateFrom) (where.appliedAt as Prisma.DateTimeNullableFilter).gte = new Date(filters.dateFrom);
      if (filters.dateTo) (where.appliedAt as Prisma.DateTimeNullableFilter).lte = new Date(filters.dateTo);
    }

    const applicants = await this.prisma.applicant.findMany({
      where,
      orderBy: { appliedAt: "desc" },
      take: Math.min(filters.limit ?? maxRows, maxRows),
      select: { id: true, fullName: true, email: true, stage: true, source: true, score: true, appliedAt: true },
    });

    return applicants.map((a) => ({
      ...a,
      appliedAt: a.appliedAt?.toISOString().slice(0, 10) ?? null,
    }));
  }

  private async searchKnowledgeBase(tenantId: string, filters: ToolFilters) {
    if (!filters.query?.trim()) {
      return { results: [] };
    }

    try {
      const limit = filters.limit ?? 3;
      const matches = await this.ai.queryCleanedContext(tenantId, filters.query, limit);

      return {
        results: matches.map((m) => ({
          source: m.source,
          externalId: m.externalId,
          metadata: m.canonicalMetadata,
          content: m.cleanedContent,
          similarity: m.similarity,
        })),
        appliedFilters: { query: filters.query, limit },
      };
    } catch (err) {
      return { error: `Failed to search company context: ${err instanceof Error ? err.message : String(err)}` };
    }
  }

  async queryIntegrationStatus(tenantId: string) {
    const [credentials, onboarding] = await Promise.all([
      this.prisma.integrationCredential.findMany({
        where: { tenantId },
        select: { provider: true, expiresAt: true },
      }),
      this.prisma.onboardingSession.findUnique({
        where: { tenantId },
        select: { pluginScope: true, answers: true, currentStep: true },
      }),
    ]);

    const answers = onboarding?.answers as Record<string, any> | null;
    const salesConfig = answers?.["sales-required"];
    const hiringConfig = answers?.["hiring-required"];

    return {
      connectedIntegrations: credentials.map(c => ({
        provider: c.provider,
        expired: new Date() >= new Date(c.expiresAt),
      })),
      onboardingScope: onboarding?.pluginScope || null,
      configuredSalesSource: salesConfig?.source || null,
      configuredHiringSource: hiringConfig?.source || null,
    };
  }
}
