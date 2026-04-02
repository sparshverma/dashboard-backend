import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { google } from "googleapis";
import crypto from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { IngestionService, IngestionResult } from "../common/ingestion.service";

type IngestApplicantInput = {
  source: string;
  externalId: string;
  fullName: string;
  email: string;
  stage: "applied" | "screening" | "interview" | "offer" | "hired" | "rejected";
};

@Injectable()
export class HiringService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ingestion: IngestionService,
  ) {}

  async pullFromGoogleSheets(tenantId: string) {
    const spreadsheetId = process.env.GOOGLE_SHEETS_SPREADSHEET_ID;
    const serviceAccountRaw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;

    if (!spreadsheetId || !serviceAccountRaw) {
      return { imported: 0, source: "google-sheets", message: "Google Sheets env vars are not configured" };
    }

    const creds = JSON.parse(serviceAccountRaw) as { client_email: string; private_key: string };
    const auth = new google.auth.JWT(creds.client_email, undefined, creds.private_key, [
      "https://www.googleapis.com/auth/spreadsheets.readonly",
    ]);
    const sheets = google.sheets({ version: "v4", auth });
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: "Form Responses 1!A:E",
    });

    const rows = res.data.values || [];
    const applicants: IngestApplicantInput[] = rows.slice(1).map((row) => ({
      source: "google-form",
      externalId: String(row[0] || crypto.randomUUID()),
      fullName: String(row[1] || "Unknown"),
      email: String(row[2] || "unknown@example.com"),
      stage: (String(row[3] || "applied") as IngestApplicantInput["stage"]),
    }));

    return this.ingestFromGoogleSheet(tenantId, applicants);
  }

  async ingestFromGoogleSheet(tenantId: string, applicants: IngestApplicantInput[]): Promise<IngestionResult> {
    return this.ingestion.submit(
      tenantId,
      "hiring",
      applicants.map((a) => ({ ...a })),
      async (tid, item) => {
        const applicant = item as unknown as IngestApplicantInput;
        await this.prisma.applicant.upsert({
          where: { tenantId_externalId: { tenantId: tid, externalId: applicant.externalId } },
          create: { tenantId: tid, ...applicant },
          update: { ...applicant },
        });
      },
    );
  }

  async funnel(tenantId: string) {
    const applicants = (await this.prisma.applicant.findMany({ where: { tenantId } })) as Array<{ stage: string }>;
    const stageCounts = applicants.reduce((acc: Record<string, number>, item: { stage: string }) => {
      acc[item.stage] = (acc[item.stage] ?? 0) + 1;
      return acc;
    }, {});
    return { totalApplicants: applicants.length, stageCounts };
  }

  topApplicants(tenantId: string) {
    return this.prisma.applicant.findMany({
      where: { tenantId },
      orderBy: [{ score: "desc" }, { createdAt: "desc" }],
      take: 5,
    });
  }

  async analytics(tenantId: string, filters: { dateFrom?: string; dateTo?: string; stage?: string; source?: string }) {
    const where: Record<string, unknown> = { tenantId };

    if (filters.dateFrom || filters.dateTo) {
      where.createdAt = {};
      if (filters.dateFrom) (where.createdAt as Record<string, unknown>).gte = new Date(filters.dateFrom);
      if (filters.dateTo) (where.createdAt as Record<string, unknown>).lte = new Date(filters.dateTo);
    }
    if (filters.stage) where.stage = filters.stage;
    if (filters.source) where.source = filters.source;

    const applicants = await this.prisma.applicant.findMany({ where: where as Prisma.ApplicantWhereInput }) as Array<{
      stage: string; source: string; createdAt: Date;
    }>;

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
      const month = a.createdAt.toISOString().slice(0, 7);
      byMonth[month] = (byMonth[month] ?? 0) + 1;
    }

    const hired = byStage["hired"] ?? 0;

    return {
      totalApplicants: total,
      hireRate: total > 0 ? hired / total : 0,
      byStage,
      bySource,
      byMonth: Object.entries(byMonth).sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => ({ month, count })),
    };
  }

  async exportData(tenantId: string, format: "csv" | "json"): Promise<{ contentType: string; data: string }> {
    const applicants = await this.prisma.applicant.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
    });

    if (format === "csv") {
      const header = "id,source,externalId,fullName,email,stage,score,createdAt";
      const rows = applicants.map((a) =>
        [a.id, a.source, a.externalId, `"${a.fullName}"`, a.email, a.stage, a.score ?? "", a.createdAt.toISOString()].join(","),
      );
      return { contentType: "text/csv", data: [header, ...rows].join("\n") };
    }

    return { contentType: "application/json", data: JSON.stringify(applicants, null, 2) };
  }
}
