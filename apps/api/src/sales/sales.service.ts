import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { IngestionService, IngestionResult } from "../common/ingestion.service";
import {
  getConfiguredSalesGoogleSheetsLink,
  loadSalesLeadsFromGoogleSheet,
  persistSalesLeads,
} from "../common/sales-google-sheets";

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
    await this.syncGoogleSheetsIfConfigured(tenantId);

    const leads = (await this.prisma.salesLead.findMany({ where: { tenantId } })) as Array<{
      valueEstimate: number;
      status: string;
    }>;
    const total = leads.length;
    const pipelineValue = leads.reduce((sum: number, lead) => sum + lead.valueEstimate, 0);
    const wonValue = leads
      .filter((lead) => lead.status === "won")
      .reduce((sum: number, lead) => sum + lead.valueEstimate, 0);
    return { totalLeads: total, pipelineValue, wonValue };
  }

  async topLeads(tenantId: string) {
    await this.syncGoogleSheetsIfConfigured(tenantId);

    return this.prisma.salesLead.findMany({
      where: { tenantId },
      orderBy: [{ score: "desc" }, { valueEstimate: "desc" }],
      take: 5,
    });
  }

  async analytics(tenantId: string, filters: { dateFrom?: string; dateTo?: string; status?: string; segment?: string }) {
    await this.syncGoogleSheetsIfConfigured(tenantId);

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
    const total = leads.length;
    const pipelineValue = leads.reduce((s, l) => s + l.valueEstimate, 0);
    const wonValue = leads.filter((l) => l.status === "won").reduce((s, l) => s + l.valueEstimate, 0);

    // Status breakdown (drill-down)
    const byStatus: Record<string, { count: number; value: number }> = {};
    for (const lead of leads) {
      if (!byStatus[lead.status]) byStatus[lead.status] = { count: 0, value: 0 };
      byStatus[lead.status].count++;
      byStatus[lead.status].value += lead.valueEstimate;
    }

    // Source segment breakdown
    const bySource: Record<string, { count: number; value: number }> = {};
    for (const lead of leads) {
      if (!bySource[lead.source]) bySource[lead.source] = { count: 0, value: 0 };
      bySource[lead.source].count++;
      bySource[lead.source].value += lead.valueEstimate;
    }

    // Time series (monthly aggregation)
    const byMonth: Record<string, { count: number; value: number }> = {};
    for (const lead of leads) {
      const month = lead.createdAt.toISOString().slice(0, 7);
      if (!byMonth[month]) byMonth[month] = { count: 0, value: 0 };
      byMonth[month].count++;
      byMonth[month].value += lead.valueEstimate;
    }

    return {
      totalLeads: total,
      pipelineValue,
      wonValue,
      conversionRate: total > 0 ? leads.filter((l) => l.status === "won").length / total : 0,
      byStatus,
      bySource,
      byMonth: Object.entries(byMonth).sort(([a], [b]) => a.localeCompare(b)).map(([month, data]) => ({ month, ...data })),
    };
  }

  async exportData(tenantId: string, format: ExportFormat): Promise<{ contentType: string; data: string }> {
    await this.syncGoogleSheetsIfConfigured(tenantId);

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

  private async syncGoogleSheetsIfConfigured(tenantId: string) {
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
