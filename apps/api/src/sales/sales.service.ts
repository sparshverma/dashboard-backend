import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { IngestionService, IngestionResult } from "../common/ingestion.service";
import { SalesSyncService } from "../common/sales-sync.service";
import { SalesMetricsService } from "../common/sales-metrics.service";
import { AiService, SalesInsightResult } from "../ai/ai.service";
import { AnalyticsCacheService, CACHE_TTL } from "../common/analytics-cache.service";
import { recycleThroughPipeline } from "../common/pipeline-recycle.helper";

type IngestLeadInput = {
  source: string;
  externalId: string;
  companyName: string;
  valueEstimate: number;
  status: "new" | "contacted" | "qualified" | "won" | "lost";
};

type ExportFormat = "csv" | "json";

type SalesRecordRow = Prisma.SalesRecordGetPayload<{ include: { categories: true } }>;

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ingestion: IngestionService,
    private readonly salesSync: SalesSyncService,
    private readonly salesMetrics: SalesMetricsService,
    private readonly ai: AiService,
    private readonly cache: AnalyticsCacheService,
  ) {}

  async ingest(tenantId: string, leads: IngestLeadInput[]): Promise<IngestionResult> {
    return this.ingestion.submit(
      tenantId,
      "sales",
      leads.map((l) => ({ ...l })),
      async (tid, item) => {
        const lead = item as unknown as IngestLeadInput;
        await this.prisma.salesLead.upsert({
          where: { tenantId_externalId: { tenantId: tid, externalId: lead.externalId } },
          create: { tenantId: tid, ...lead },
          update: { ...lead },
        });

        // Mirror to SalesRecord for analytics support
        const record = await this.prisma.salesRecord.upsert({
          where: { tenantId_externalId: { tenantId: tid, externalId: lead.externalId } },
          create: {
            tenantId: tid,
            externalId: lead.externalId,
            recordDate: new Date(),
            totalValue: lead.valueEstimate,
            channel: lead.source || "csv-excel",
            product: lead.companyName,
          },
          update: {
            totalValue: lead.valueEstimate,
            channel: lead.source || "csv-excel",
            product: lead.companyName,
          },
        });

        await this.prisma.salesRecordCategory.upsert({
          where: {
            salesRecordId_categoryName: {
              salesRecordId: record.id,
              categoryName: lead.status || "new",
            },
          },
          create: {
            salesRecordId: record.id,
            categoryName: lead.status || "new",
            value: lead.valueEstimate,
          },
          update: {
            value: lead.valueEstimate,
          },
        });
      },
      async (tid, item) => {
        const lead = item as unknown as IngestLeadInput;
        await recycleThroughPipeline(tid, lead.source || "sales-upload", lead);
      },
    );
  }

  async trends(tenantId: string) {
    await this.salesSync.refreshConfiguredSalesSource(tenantId);

    const leads = (await this.prisma.salesLead.findMany({ where: { tenantId } })) as Array<{
      valueEstimate: number;
      status: string;
      source: string;
      createdAt: Date;
    }>;

    return this.salesMetrics.buildSummary(leads);
  }

  async topLeads(tenantId: string) {
    await this.salesSync.refreshConfiguredSalesSource(tenantId);

    return this.prisma.salesLead.findMany({
      where: { tenantId },
      orderBy: [{ score: "desc" }, { valueEstimate: "desc" }],
      take: 5,
    });
  }

  async analytics(tenantId: string, filters: { dateFrom?: string; dateTo?: string; status?: string; segment?: string }) {
    await this.salesSync.refreshConfiguredSalesSource(tenantId);

    const where: Record<string, unknown> = { tenantId };

    if (filters.dateFrom || filters.dateTo) {
      where.createdAt = {};
      if (filters.dateFrom) (where.createdAt as Record<string, unknown>).gte = new Date(filters.dateFrom);
      if (filters.dateTo) (where.createdAt as Record<string, unknown>).lte = new Date(filters.dateTo);
    }
    if (filters.status) where.status = filters.status;
    if (filters.segment) where.source = filters.segment;

    const leads = await this.prisma.salesLead.findMany({ where: where as Prisma.SalesLeadWhereInput }) as Array<{
      valueEstimate: number; status: string; source: string; createdAt: Date;
    }>;

    // Aggregate metrics
    return this.salesMetrics.buildBreakdown(leads);
  }

  async exportData(tenantId: string, format: ExportFormat): Promise<{ contentType: string; data: string }> {
    await this.salesSync.refreshConfiguredSalesSource(tenantId);

    const leads = await this.prisma.salesLead.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
    });

    if (format === "csv") {
      const header = "id,source,externalId,companyName,valueEstimate,status,score,createdAt";
      const rows = leads.map((l) =>
        [l.id, l.source, l.externalId, `"${l.companyName}"`, l.valueEstimate, l.status, l.score ?? "", l.createdAt.toISOString()].join(","),
      );
      return { contentType: "text/csv", data: [header, ...rows].join("\n") };
    }

    return { contentType: "application/json", data: JSON.stringify(leads, null, 2) };
  }

  // ── Transactional Sales Record Endpoints ──────────────────────────────

  async products(tenantId: string): Promise<string[]> {
    const cacheKey = this.cache.buildKey(tenantId, "sales", "products");
    const cached = this.cache.get<string[]>(cacheKey);
    if (cached !== undefined) return cached;

    const rows = await this.prisma.salesRecord.findMany({
      where: { tenantId, product: { not: null } },
      select: { product: true },
      distinct: ["product"],
      orderBy: { product: "asc" },
    });
    const result = rows.map((r) => r.product!).filter(Boolean);
    this.cache.set(cacheKey, result, CACHE_TTL.SCHEMA);
    return result;
  }

  async channels(tenantId: string): Promise<string[]> {
    const cacheKey = this.cache.buildKey(tenantId, "sales", "channels");
    const cached = this.cache.get<string[]>(cacheKey);
    if (cached !== undefined) return cached;

    const rows = await this.prisma.salesRecord.findMany({
      where: { tenantId, channel: { not: null } },
      select: { channel: true },
      distinct: ["channel"],
      orderBy: { channel: "asc" },
    });
    const result = rows.map((r) => r.channel!).filter(Boolean);
    this.cache.set(cacheKey, result, CACHE_TTL.SCHEMA);
    return result;
  }

  async daily(tenantId: string, filters: { dateFrom?: string; dateTo?: string; product?: string; channel?: string } = {}) {
    const cacheKey = this.cache.buildKey(tenantId, "sales", "daily", filters.dateFrom, filters.dateTo, filters.product, filters.channel);
    const cached = this.cache.get<unknown>(cacheKey);
    if (cached !== undefined) return cached;

    const where: Prisma.SalesRecordWhereInput = { tenantId };
    if (filters.dateFrom || filters.dateTo) {
      where.recordDate = {};
      if (filters.dateFrom) (where.recordDate as Prisma.DateTimeFilter).gte = new Date(filters.dateFrom);
      if (filters.dateTo) (where.recordDate as Prisma.DateTimeFilter).lte = new Date(filters.dateTo);
    }
    if (filters.product) where.product = filters.product;
    if (filters.channel) where.channel = filters.channel;

    let records: SalesRecordRow[] = [];
    try {
      records = await this.prisma.salesRecord.findMany({
        where,
        include: { categories: true },
        orderBy: { recordDate: "asc" },
      });
    } catch (error) {
      console.error(`[SalesService] daily findMany failed for tenant ${tenantId}:`, error);
      return [];
    }

    const result = this.salesMetrics.buildDailyBreakdown(records);
    this.cache.set(cacheKey, result);
    return result;
  }

  async monthly(tenantId: string, filters: { dateFrom?: string; dateTo?: string; product?: string; channel?: string } = {}) {
    const cacheKey = this.cache.buildKey(tenantId, "sales", "monthly", filters.dateFrom, filters.dateTo, filters.product, filters.channel);
    const cached = this.cache.get<unknown>(cacheKey);
    if (cached !== undefined) return cached;

    const where: Prisma.SalesRecordWhereInput = { tenantId };
    if (filters.dateFrom || filters.dateTo) {
      where.recordDate = {};
      if (filters.dateFrom) (where.recordDate as Prisma.DateTimeFilter).gte = new Date(filters.dateFrom);
      if (filters.dateTo) (where.recordDate as Prisma.DateTimeFilter).lte = new Date(filters.dateTo);
    }
    if (filters.product) where.product = filters.product;
    if (filters.channel) where.channel = filters.channel;

    let records: SalesRecordRow[] = [];
    try {
      records = await this.prisma.salesRecord.findMany({
        where,
        include: { categories: true },
      });
    } catch (error) {
      console.error(`[SalesService] monthly findMany failed for tenant ${tenantId}:`, error);
      return [];
    }

    const result = this.salesMetrics.buildMonthlyBreakdown(records);
    this.cache.set(cacheKey, result);
    return result;
  }

  async categoryDistribution(tenantId: string, filters: { dateFrom?: string; dateTo?: string; product?: string; channel?: string } = {}) {
    const cacheKey = this.cache.buildKey(tenantId, "sales", "categories", filters.dateFrom, filters.dateTo, filters.product, filters.channel);
    const cached = this.cache.get<unknown>(cacheKey);
    if (cached !== undefined) return cached;

    const where: Prisma.SalesRecordWhereInput = { tenantId };
    if (filters.dateFrom || filters.dateTo) {
      where.recordDate = {};
      if (filters.dateFrom) (where.recordDate as Prisma.DateTimeFilter).gte = new Date(filters.dateFrom);
      if (filters.dateTo) (where.recordDate as Prisma.DateTimeFilter).lte = new Date(filters.dateTo);
    }
    if (filters.product) where.product = filters.product;
    if (filters.channel) where.channel = filters.channel;

    let records: SalesRecordRow[] = [];
    try {
      records = await this.prisma.salesRecord.findMany({
        where,
        include: { categories: true },
      });
    } catch (error) {
      console.error(`[SalesService] categoryDistribution findMany failed for tenant ${tenantId}:`, error);
      return [];
    }

    const result = this.salesMetrics.buildCategoryDistribution(records);
    this.cache.set(cacheKey, result);
    return result;
  }

  async categoryTrends(tenantId: string, filters: { dateFrom?: string; dateTo?: string; product?: string; channel?: string } = {}) {
    const cacheKey = this.cache.buildKey(tenantId, "sales", "cat-trends", filters.dateFrom, filters.dateTo, filters.product, filters.channel);
    const cached = this.cache.get<unknown>(cacheKey);
    if (cached !== undefined) return cached;

    const where: Prisma.SalesRecordWhereInput = { tenantId };
    if (filters.dateFrom || filters.dateTo) {
      where.recordDate = {};
      if (filters.dateFrom) (where.recordDate as Prisma.DateTimeFilter).gte = new Date(filters.dateFrom);
      if (filters.dateTo) (where.recordDate as Prisma.DateTimeFilter).lte = new Date(filters.dateTo);
    }
    if (filters.product) where.product = filters.product;
    if (filters.channel) where.channel = filters.channel;

    let records: SalesRecordRow[] = [];
    try {
      records = await this.prisma.salesRecord.findMany({
        where,
        include: { categories: true },
      });
    } catch (error) {
      console.error(`[SalesService] categoryTrends findMany failed for tenant ${tenantId}:`, error);
      return [];
    }

    const result = this.salesMetrics.buildCategoryTrends(records);
    this.cache.set(cacheKey, result);
    return result;
  }

  async insights(tenantId: string, filters: { dateFrom?: string; dateTo?: string; preset?: string } = {}) {
    let syncError: string | null = null;
    try {
      await this.salesSync.refreshConfiguredSalesRecords(tenantId);
    } catch (syncErr: unknown) {
      const e = syncErr as { code?: string; message?: string };
      syncError = e.message ?? "Sync failed";
    }

    const where: Record<string, unknown> = { tenantId };
    if (filters.dateFrom || filters.dateTo) {
      where.recordDate = {};
      if (filters.dateFrom) (where.recordDate as Record<string, unknown>).gte = new Date(filters.dateFrom);
      if (filters.dateTo) (where.recordDate as Record<string, unknown>).lte = new Date(filters.dateTo);
    }

    let records: SalesRecordRow[] = [];
    try {
      records = await this.prisma.salesRecord.findMany({
        where: where as Prisma.SalesRecordWhereInput,
        include: { categories: true },
      });
    } catch (error) {
      console.error(`[SalesService] insights findMany failed for tenant ${tenantId}:`, error);
      return { ok: false, error: "Data fetch failed" };
    }

    const summary = this.salesMetrics.buildInsightsSummary(records);

    const session = await this.prisma.onboardingSession.findUnique({
      where: { tenantId },
      select: { answers: true },
    });
    const answers = session?.answers as Record<string, unknown> | null;
    const salesStep = answers?.["sales-required"] as Record<string, unknown> | null;
    const currencyCode = (salesStep?.currency as string | null) ?? "INR";

    const periodLabel = filters.preset
      ? filters.preset
      : filters.dateFrom && filters.dateTo
        ? `${filters.dateFrom} to ${filters.dateTo}`
        : "All time";

    let aiInsight: SalesInsightResult | null = null;
    try {
      aiInsight = await this.ai.buildSalesInsightAnalysis({
        tenantId,
        currencyCode,
        periodLabel,
        totalRevenue: summary.totalRevenue,
        covers: summary.covers,
        netProfit: summary.netProfit,
        profitMargin: summary.profitMargin,
        foodCostPct: summary.foodCostPct,
        laborCostPct: summary.laborCostPct,
        revenueComponents: summary.revenueComponents,
      });
    } catch (aiErr) {
      console.error(`[SalesService] AI insight failed for tenant ${tenantId}:`, aiErr);
    }

    return { ok: true, syncError, currencyCode, ...summary, aiInsight };
  }

  async schema(tenantId: string) {
    const cacheKey = this.cache.buildKey(tenantId, "sales", "schema");
    const cached = this.cache.get<{ categories: string[]; currencyCode: string | null }>(cacheKey);
    if (cached !== undefined) return cached;

    try {
      const outcome = await this.salesSync.refreshConfiguredSalesRecordsWithDiagnostics(tenantId);
      const result = { categories: outcome.categories, currencyCode: outcome.currencyCode };
      this.cache.set(cacheKey, result, CACHE_TTL.SCHEMA);
      return result;
    } catch (error) {
      console.error(`[SalesService] schema refresh failed for tenant ${tenantId}:`, error);
      return { categories: [], currencyCode: null };
    }
  }
}
