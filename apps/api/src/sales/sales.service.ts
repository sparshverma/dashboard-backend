import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { IngestionService, IngestionResult } from "../common/ingestion.service";
import { SalesSyncService } from "../common/sales-sync.service";
import { SalesMetricsService } from "../common/sales-metrics.service";

type IngestLeadInput = {
  source: string;
  externalId: string;
  companyName: string;
  valueEstimate: number;
  status: "new" | "contacted" | "qualified" | "won" | "lost";
};

type ExportFormat = "csv" | "json";

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ingestion: IngestionService,
    private readonly salesSync: SalesSyncService,
    private readonly salesMetrics: SalesMetricsService,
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

  async monthly(tenantId: string, filters: { dateFrom?: string; dateTo?: string } = {}) {
    try {
      await this.salesSync.refreshConfiguredSalesRecords(tenantId);
    } catch (syncErr: unknown) {
      const e = syncErr as { code?: string; message?: string };
      return { ok: false, partial: true, sourceKey: "sales-monthly", errorCode: e.code ?? "SYNC_FAILED", message: e.message ?? "Sales sync failed" };
    }

    const where: Record<string, unknown> = { tenantId };
    if (filters.dateFrom || filters.dateTo) {
      where.recordDate = {};
      if (filters.dateFrom) (where.recordDate as Record<string, unknown>).gte = new Date(filters.dateFrom);
      if (filters.dateTo) (where.recordDate as Record<string, unknown>).lte = new Date(filters.dateTo);
    }

    let records: any[] = [];
    try {
      records = await this.prisma.salesRecord.findMany({
        where: where as Prisma.SalesRecordWhereInput,
        include: { categories: true },
      });
    } catch (error) {
      console.error(`[SalesService] monthly findMany failed for tenant ${tenantId}:`, error);
      return [];
    }
    
    return this.salesMetrics.buildMonthlyBreakdown(records);
  }

  async categoryDistribution(tenantId: string, filters: { dateFrom?: string; dateTo?: string } = {}) {
    try {
      await this.salesSync.refreshConfiguredSalesRecords(tenantId);
    } catch (syncErr: unknown) {
      const e = syncErr as { code?: string; message?: string };
      return { ok: false, partial: true, sourceKey: "sales-categories", errorCode: e.code ?? "SYNC_FAILED", message: e.message ?? "Sales sync failed" };
    }

    const where: Record<string, unknown> = { tenantId };
    if (filters.dateFrom || filters.dateTo) {
      where.recordDate = {};
      if (filters.dateFrom) (where.recordDate as Record<string, unknown>).gte = new Date(filters.dateFrom);
      if (filters.dateTo) (where.recordDate as Record<string, unknown>).lte = new Date(filters.dateTo);
    }

    let records: any[] = [];
    try {
      records = await this.prisma.salesRecord.findMany({
        where: where as Prisma.SalesRecordWhereInput,
        include: { categories: true },
      });
    } catch (error) {
      console.error(`[SalesService] categoryDistribution findMany failed for tenant ${tenantId}:`, error);
      return [];
    }
    
    return this.salesMetrics.buildCategoryDistribution(records);
  }

  async categoryTrends(tenantId: string, filters: { dateFrom?: string; dateTo?: string } = {}) {
    try {
      await this.salesSync.refreshConfiguredSalesRecords(tenantId);
    } catch (syncErr: unknown) {
      const e = syncErr as { code?: string; message?: string };
      return { ok: false, partial: true, sourceKey: "sales-trends", errorCode: e.code ?? "SYNC_FAILED", message: e.message ?? "Sales sync failed" };
    }

    const where: Record<string, unknown> = { tenantId };
    if (filters.dateFrom || filters.dateTo) {
      where.recordDate = {};
      if (filters.dateFrom) (where.recordDate as Record<string, unknown>).gte = new Date(filters.dateFrom);
      if (filters.dateTo) (where.recordDate as Record<string, unknown>).lte = new Date(filters.dateTo);
    }

    let records: any[] = [];
    try {
      records = await this.prisma.salesRecord.findMany({
        where: where as Prisma.SalesRecordWhereInput,
        include: { categories: true },
      });
    } catch (error) {
      console.error(`[SalesService] categoryTrends findMany failed for tenant ${tenantId}:`, error);
      return [];
    }
    
    return this.salesMetrics.buildCategoryTrends(records);
  }

  async schema(tenantId: string) {
    try {
      const outcome = await this.salesSync.refreshConfiguredSalesRecordsWithDiagnostics(tenantId);
      return { categories: outcome.categories, currencyCode: outcome.currencyCode };
    } catch (error) {
      console.error(`[SalesService] schema refresh failed for tenant ${tenantId}:`, error);
      return { categories: [], currencyCode: null };
    }
  }
}
